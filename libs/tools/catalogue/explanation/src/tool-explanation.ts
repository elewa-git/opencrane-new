/** @file Check the viewer and return only the tool details their membership permits. */
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { MemberRole } from '@opencrane/events-people-membership';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import type { GroupOptions as MembershipOptions } from '@opencrane/people-groups/options';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';
import { CheckedGrant, ReviewStatus } from '@opencrane/protocol-people-inventory/review';
import type { MemberAccessRow, ToolAccessExplanation } from '@opencrane/protocol-people-inventory/types';
import { memberInventory } from '@opencrane/people-inventory';
import { checkedToolGrants, explanationPolicy, explainTool, toolReviewRevision }
  from './access-explanation.ts';
import type { ExplanationTarget } from './tool-explanation.types.ts';

/** Share one deadline across the membership, grant and policy checks. */
const explanationTimeoutMs = 10_000;

/** Require an active admin to read another member’s permissions. */
export async function explanationViewerIsAdmin(options: MembershipOptions, viewerId: string,
  requesterId: string)
{
  const membership = await currentMembership(options.store, options.silo, viewerId);
  const adminRole = membership.role === MemberRole.Owner || membership.role === MemberRole.Admin;
  if (viewerId !== requesterId || adminRole)
  {
    await readActiveMember(options.store, options.binding, viewerId, MemberRole.Admin);
    return true;
  }
  return false;
}

/** Check the viewer before reading private tool rules, including for guessed ids. */
function requireServerViewer(admin: boolean,
  person: Awaited<ReturnType<typeof checkedToolGrants>>['person'])
{
  if (admin)
  {
    return;
  }
  if (person === CheckedGrant.Unavailable)
  {
    throw new Error('Server visibility could not be checked');
  }
  if (person !== CheckedGrant.Allowed)
  {
    throw new MemberAccessRefused('Server is not visible');
  }
}

/** Check the requester and assistant before showing saved grants or tool rules. */
export async function loadExplanation(options: MembershipOptions, serverId: string,
  selection: ExplanationTarget, admin: boolean): Promise<ToolAccessExplanation>
{
  const deadline = performance.now() + explanationTimeoutMs;
  const { requesterId, assistantId, toolName } = selection;
  const target = await currentMembership(options.store, options.silo,
    requesterId, undefined, deadline);
  if (!target.role)
  {
    throw new MemberAccessRefused('Unknown requester');
  }
  const inventory = await memberInventory(options, requesterId, deadline);
  if (!inventory.assistantIds.includes(assistantId))
  {
    if (!inventory.complete)
    {
      throw new Error('Requester context could not be checked completely');
    }
    throw new MemberAccessRefused('Assistant is outside this requester context');
  }
  const grants = await checkedToolGrants(options, inventory, requesterId, serverId, assistantId);
  requireServerViewer(admin, grants.person);
  const policy = await explanationPolicy(options, serverId, deadline);
  /** Use only a tool from the current policy for this server. */
  function matchesTool(tool: typeof policy.tools[number])
  {
    return tool.name === toolName;
  }
  if (!policy.serverId || !policy.tools.some(matchesTool))
  {
    throw new MemberAccessRefused('Server or tool is not visible');
  }
  if (grants.person === CheckedGrant.Denied || grants.assistant === CheckedGrant.Denied)
  {
    return { requesterId, serverId, assistantId, toolName, checkedAt: new Date().toISOString(),
      ...grants, complete: false, availability: ReviewStatus.Unavailable };
  }
  const explanation = explainTool(inventory, assistantId, toolName, policy, grants);
  const sources: MemberAccessRow['sources'] = [];
  for (const row of inventory.rows)
  {
    if (row.resourceType !== AssistantGrantResource.ToolServer || row.resourceId !== serverId)
    {
      continue;
    }
    for (const source of row.sources)
    {
      if (source.granteeKind !== GranteeKind.Assistant || source.granteeId === assistantId)
      {
        sources.push(source);
      }
    }
  }
  const unavailableSections = [...inventory.unavailableSections, 'publication'];
  const body = { ...explanation, requesterId, serverId, sources, complete: false,
    unavailableSections, reviewRevision: toolReviewRevision(inventory.reviewRevision, policy) };
  return body;
}
