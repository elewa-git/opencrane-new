/** @file Explain how saved grants and policy checks affect a member’s access to a tool. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { memberAuthorisation } from '@opencrane/authz';
import { MemberAccessRefused } from '@opencrane/people';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable } from '@opencrane/projections';
import type { ToolPolicy } from '@opencrane/protocol/integrations';
import {
  CheckedGrant, ProfileStatus, ReviewStatus, maximumToolExplanations,
} from '@opencrane/protocol-people-inventory/review';
import type { MemberAccessRow, ToolExplanation } from '@opencrane/protocol-people-inventory/types';
import type { GroupOptions } from '@opencrane/people';
import type { memberInventory } from '@opencrane/people/inventory';

type Inventory = Awaited<ReturnType<typeof memberInventory>>;

/** Refuse to explain a policy when rebuilding it would exceed the history limit. */
const maximumPolicyEvents = 10_000;

/** Read a bounded history for the requested server and check the silo of each event. */
export async function explanationPolicy(options: GroupOptions, serverId: string,
  deadline: number)
{
  const rows: StoredEvent[] = [];
  for await (const row of options.store.readStream(`mcp-${serverId}`, 1, deadline)) {
    if (row.event.silo !== options.silo) {
      throw new MemberAccessRefused('Wrong silo');
    }
    if (rows.length >= maximumPolicyEvents || performance.now() >= deadline) {
      throw new Error('Tool history limit exceeded');
    }
    rows.push(row);
  }
  let policy = emptyToolPolicy();
  for (const row of rows) {
    policy = applyToolPolicy(policy, row.event, row.sequence);
  }
  return { ...policy, published: isToolPolicyAvailable(policy) };
}

type GrantResult = ToolExplanation['person'];

/** Explain missing grants separately from permission checks that could not finish. */
function permissionReasons(person: GrantResult, assistant: GrantResult, actsFor: GrantResult)
{
  const reasons: string[] = [];
  if (person === CheckedGrant.Denied) {
    reasons.push('missing_requester_grant');
  }
  if (assistant === CheckedGrant.Denied) {
    reasons.push('missing_assistant_grant');
  }
  if (actsFor === CheckedGrant.Denied) {
    reasons.push('cannot_act_for_assistant');
  }
  if ([person, assistant, actsFor].includes(CheckedGrant.Unavailable)) {
    reasons.push('iam_unavailable');
  }
  return reasons;
}

/** Require complete grant evidence before reporting missing tool access. */
function requireCompleteGrantAbsence(inventory: Inventory, row: MemberAccessRow | undefined,
  person: GrantResult, assistant: GrantResult)
{
  if (inventory.grantInputsComplete) {
    return;
  }
  // Check only access inputs. Delayed chat tables cannot change a saved grant.
  if (!row || person === CheckedGrant.Denied || assistant === CheckedGrant.Denied) {
    throw new Error('Grant absence could not be checked completely');
  }
}

/** Check the requester, the assistant and permission to act for that assistant. */
export async function checkedToolGrants(options: GroupOptions, inventory: Inventory,
  requesterId: string, serverId: string, assistantId: string)
{
  /** Find the tool server in the checked member inventory. */
  function matchesServer(row: MemberAccessRow)
  {
    return row.resourceType === 'mcp_server' && row.resourceId === serverId;
  }
  /** Select the assistant the caller asked about. */
  function matchesAssistant(assistant: MemberAccessRow['eligibility']['assistants'][number])
  {
    return assistant.assistantId === assistantId;
  }
  const row = inventory.rows.find(matchesServer);
  const savedAssistant = row?.eligibility.assistants.find(matchesAssistant);
  const auth = memberAuthorisation(options.binding);
  let person: GrantResult = row?.eligibility.person ?? CheckedGrant.Denied;
  const assistant: GrantResult = savedAssistant?.grant ?? CheckedGrant.Denied;
  requireCompleteGrantAbsence(inventory, row, person, assistant);
  if (!row) {
    const permission = await auth.use('person', requesterId, 'mcp_server', serverId);
    if (permission.status === 'unavailable' || permission.allowed) {
      throw new Error('Permission and saved grant absence could not be confirmed');
    }
  }
  // Require a saved requester source even if IAM still returns a revoked permission.
  /** Recognise a grant to the requester or their group. */
  function requesterSource(source: MemberAccessRow['sources'][number])
  {
    return source.granteeKind === 'member' || source.kind === 'group';
  }
  if (person === CheckedGrant.Allowed && !row?.sources.some(requesterSource)) {
    if (!inventory.grantInputsComplete) {
      throw new Error('Requester grant inputs could not be checked completely');
    }
    person = CheckedGrant.Denied;
  }
  const acting = await auth.actsFor(requesterId, assistantId);
  let actsFor: GrantResult = CheckedGrant.Denied;
  if (acting.status === 'unavailable') {
    actsFor = CheckedGrant.Unavailable;
  } else if (acting.allowed) {
    actsFor = CheckedGrant.Allowed;
  }
  const reasons = permissionReasons(person, assistant, actsFor);
  return { person, assistant, actsFor, reasons };
}

/** Explain why a reviewed tool cannot currently be used. */
function policyReasons(policy: ToolPolicy, tool: ToolPolicy['tools'][number] | undefined,
  profile: ToolExplanation['profile'], freshness: ToolExplanation['freshness'])
{
  const reasons = ['publication_unavailable'];
  if (profile === ProfileStatus.Absent) {
    reasons.push('profile_not_available_yet');
  } else if (profile !== ProfileStatus.NotRequired) {
    reasons.push('profile_unavailable');
  }
  if (!tool) {
    reasons.push('tool_not_found');
  }
  if (!tool?.reviewed) {
    reasons.push('review_required');
  }
  if (tool?.mode === 'block') {
    reasons.push('tool_blocked');
  }
  if (!policy.published) {
    reasons.push('not_published');
  }
  if (freshness !== ReviewStatus.Current) {
    reasons.push('catalogue_not_current');
  }
  return reasons;
}

/** Combine permission and policy checks without calling the tool. */
export function explainTool(inventory: Inventory, assistantId: string, toolName: string,
  policy: ToolPolicy, grants: Awaited<ReturnType<typeof checkedToolGrants>>): ToolExplanation
{
  /** Find the exact tool named in the request. */
  function matchesTool(tool: ToolPolicy['tools'][number])
  {
    return tool.name === toolName;
  }
  const tool = policy.tools.find(matchesTool);
  let profile: ToolExplanation['profile'] = inventory.personalConnections.status;
  if (policy.accountMode === 'none') {
    profile = ProfileStatus.NotRequired;
  }
  let freshness: ToolExplanation['freshness'] = ReviewStatus.Unavailable;
  const now = Date.now();
  if (policy.checkedAt && policy.expiresAt && Date.parse(policy.checkedAt) <= now &&
      Date.parse(policy.expiresAt) > now) {
    freshness = ReviewStatus.Current;
  }
  const policyRefusals = policyReasons(policy, tool, profile, freshness);
  const reasons = [...grants.reasons, ...policyRefusals];
  if (!inventory.complete) {
    reasons.push('inventory_unavailable');
  }
  // Keep availability closed until the gateway can acknowledge this exact publication.
  return { assistantId, toolName, checkedAt: new Date().toISOString(),
    person: grants.person, assistant: grants.assistant, actsFor: grants.actsFor,
    profile, mode: tool?.mode ?? null,
    review: tool?.reviewed ? ReviewStatus.Current : ReviewStatus.Unavailable,
    publication: ReviewStatus.Unavailable, freshness,
    policySequence: policy.sequence, policyRevision: policy.policyRevision,
    catalogueCheckedAt: policy.checkedAt, catalogueExpiresAt: policy.expiresAt,
    availability: ReviewStatus.Unavailable, reasons };
}

/** Bind the explanation to the inventory and policy used for the review. */
export function toolReviewRevision(inventoryRevision: string, policy: ToolPolicy)
{
  const positions = [inventoryRevision, policy.sequence, policy.policyRevision];
  return sha256HexOfJson(positions);
}

/** Add bounded explanations without reporting incomplete results as totals. */
export async function extendToolAvailability(options: GroupOptions, memberId: string,
  inventory: Inventory, deadline: number)
{
  for (const row of inventory.rows) {
    if (row.resourceType !== 'mcp_server') {
      continue;
    }
    const policy = await explanationPolicy(options, row.resourceId, deadline);
    const completePolicy = policy.catalogue !== null &&
      policy.catalogue.toolCount === policy.tools.length;
    const explanations: ToolExplanation[] = [];
    let overflow = false;
    for (const assistant of row.eligibility.assistants) {
      const grants = await checkedToolGrants(options, inventory, memberId, row.resourceId,
        assistant.assistantId);
      for (const tool of policy.tools) {
        if (explanations.length >= maximumToolExplanations) {
          overflow = true;
          break;
        }
        if (performance.now() >= deadline) {
          throw new Error('Tool explanation deadline exceeded');
        }
        const explanation = explainTool(inventory, assistant.assistantId, tool.name,
          policy, grants);
        explanations.push(explanation);
      }
      if (overflow) {
        break;
      }
    }
    row.eligibility.toolExplanations = explanations;
    row.eligibility.toolExplanationTotal = null;
    if (!overflow && completePolicy) {
      row.eligibility.toolExplanationTotal = explanations.length;
    }
    if (!completePolicy) {
      inventory.unavailableSections.push('tool_policy');
    }
    if (overflow) {
      inventory.unavailableSections.push('tool_limits');
    }
  }
}
