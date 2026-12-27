/** @file Confirm eligibility for one spending limit before asking Models for the allowance. */
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { computerSummary } from '@opencrane/auth-computers/summary';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { grantStream, memberAuthorisation, ResourceSubject } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import {
  MaintenanceReason,
  memoryMaintenanceBoundDataSchema,
  memoryMaintenanceRecordedDataSchema,
} from '@opencrane/events-memory-records';
import { memoryPolicyServerId, MemoryTool } from '@opencrane/events-memory-recall/server';
import { AssistantKind, AssistantGrantResource } from '@opencrane/events-agents/kinds';
import { maintenanceBudgetTask } from '@opencrane/events-budgets/roots';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { sha256HexOfJson as digestIdentity } from '@opencrane/events-digest';
import { GrantEventType, readFacts, writeFacts } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { ProviderBindingState } from '@opencrane/events-models-providers/choices';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { readAssistant, MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { decisionProvider } from '@opencrane/models/decision-provider';
import { providerTurnAdmission } from '@opencrane/models-providers-turns';
import { RootBudgetRefused } from '@opencrane/models/root-budget';
import { modelForTask } from '@opencrane/models-routing';
import { isActiveModel, priceTableId } from '@opencrane/models-pricing';
import { logCauseSchema } from '@opencrane/observability-sanitisation';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { MemberAccessStatus } from '@opencrane/people/member-refusal';
import { groupMembership, PayingGroupRefused } from '@opencrane/people-access/paying-group';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import type { ProviderSecrets } from '@opencrane/secrets-files/provider-secrets.types';
import { readToolPolicy } from '@opencrane/tools-review/choices';

import type { MaintenanceAdmission } from './maintenance-root.types.ts';

const accessReadMs = 10_000;
const nightlyAllowanceCents = 100;
const integer = z.int();
const text = z.string();

type Binding = z.infer<typeof memoryMaintenanceBoundDataSchema>;
type Intent = z.infer<typeof memoryMaintenanceRecordedDataSchema>;
type AccessKind = typeof AssistantGrantResource.Model | typeof AssistantGrantResource.ToolServer |
  typeof readFacts | typeof writeFacts;
type Recipient = typeof GranteeKind.Member | typeof GranteeKind.Assistant;

const readyComputer = z.object({
  assistantId: text,
  computerId: text,
  generation: integer.positive(),
});
const grantFields = z.object({
  granteeKind: text.optional(),
  granteeId: text,
  resourceType: text,
  resourceId: text,
});

/** Explain why this night could not reserve its allowance without exposing provider details. */
export class MaintenanceRootRefused extends Error
{
  /** Save only a recognised refusal on the nightly receipt. */
  readonly reason: typeof MaintenanceReason.ProviderUnavailable |
    typeof MaintenanceReason.AccessDenied | typeof MaintenanceReason.AccessUnavailable |
    typeof MaintenanceReason.BudgetUnavailable | typeof MaintenanceReason.PriceUnavailable;

  /** Keep the reason for the refusal on the saved nightly receipt. */
  constructor(reason: MaintenanceRootRefused['reason'], options?: ErrorOptions)
  {
    super('Maintenance root refused', options);
    this.reason = reason;
  }
}

/** Keep the last checked position, including zero for an empty stream. */
function lastPosition(rows: StoredEvent[]): number
{
  return rows.at(-1)?.sequence ?? 0;
}

/** Require the grant to belong to this resource and account for later revocations. */
function latestGrant(
  rows: StoredEvent[],
  kind: Recipient,
  id: string,
  resourceType: AccessKind,
  resourceId: string,
)
{
  let active: StoredEvent | undefined;
  for (const row of rows) {
    const data = grantFields.parse(row.event.data);
    if (data.resourceType !== resourceType || data.resourceId !== resourceId ||
        row.event.subject !== grantStream(resourceType, resourceId)) {
      throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
    }
    if (data.granteeId !== id ||
        (data.granteeKind !== undefined && data.granteeKind !== kind)) {
      continue;
    }
    if (row.event.type === GrantEventType.Given && data.granteeKind === kind) {
      active = row;
    }
    if (row.event.type === GrantEventType.Revoked) {
      active = undefined;
    }
  }
  return active;
}

/** Confirm that both grants have reached the permission service and still allow use. */
async function requireGrant(
  options: MemoryOptions,
  binding: Binding,
  kind: AccessKind,
  resourceId: string,
  rows: StoredEvent[],
)
{
  const { memberId: requester, assistantId } = binding;
  const member = latestGrant(rows, GranteeKind.Member, requester, kind, resourceId);
  const assistant = latestGrant(rows, GranteeKind.Assistant, assistantId, kind, resourceId);
  if (!member || !assistant)
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  const auth = memberAuthorisation(options.binding);
  if (!await auth.applied(member.event.id) || !await auth.applied(assistant.event.id)) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  const memberUse = await auth.use(ResourceSubject.Person, requester, kind, resourceId);
  const assistantUse = await auth.use(ResourceSubject.Assistant, assistantId, kind, resourceId);
  if (memberUse.status === MemberAccessStatus.Unavailable ||
      assistantUse.status === MemberAccessStatus.Unavailable) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  if (!memberUse.allowed || !assistantUse.allowed) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  }
}

/** Require a personal assistant that still acts for this member and payer. */
async function requireAssistantAccess(options: MemoryOptions, binding: Binding)
{
  const requester = binding.memberId;
  const assistantId = binding.assistantId;
  const { assistant, created } = await readAssistant(options, assistantId);
  if (assistant.ownerId !== requester || assistant.kind !== AssistantKind.Personal ||
      (assistant.payingGroupId &&
        assistant.payingGroupId !== binding.payingGroupId)) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  }
  const auth = memberAuthorisation(options.binding);
  if (!await auth.applied(created.id)) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  const acting = await auth.actsFor(requester, assistantId);
  if (acting.status === MemberAccessStatus.Unavailable) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  if (!acting.allowed)
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
}

/** Read the short access histories before starting the final two-second check. */
async function accessPreparation(options: MemoryOptions, binding: Binding, model: string)
{
  const requester = binding.memberId;
  const assistantId = binding.assistantId;
  if (binding.scopeKind !== MemoryScopeKind.Person || binding.ownerId !== requester) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  }
  const subjects = [
    `member-${requester}`, `assistant-${assistantId}`,
    `team-${binding.payingGroupId}`, grantStream(AssistantGrantResource.Model, model),
    grantStream(AssistantGrantResource.ToolServer, memoryPolicyServerId),
    grantStream(readFacts, binding.scopeId),
    grantStream(writeFacts, binding.scopeId),
  ];
  const deadline = performance.now() + accessReadMs;
  /** Share the same deadline across all access reads for the night. */
  function readSubject(subject: string)
  {
    return history(options.store, subject, options.silo, deadline);
  }
  const reads = subjects.map(readSubject);
  const histories = await Promise.all(reads);
  const positions = new Map<string, number>();
  for (let index = 0; index < subjects.length; index++) {
    positions.set(subjects[index]!, lastPosition(histories[index]!));
  }
  try {
    await readActiveMember(options.store, options.binding, requester);
    await groupMembership(options.store, options.silo, requester,
      binding.payingGroupId, { binding: options.binding, deadline });
    await requireAssistantAccess(options, binding);
    const [, , , modelGrants, toolGrants, readers, writers] = histories;
    await requireGrant(options, binding, AssistantGrantResource.Model, model, modelGrants!);
    await requireGrant(options, binding, AssistantGrantResource.ToolServer,
      memoryPolicyServerId, toolGrants!);
    await requireGrant(options, binding, readFacts, binding.scopeId, readers!);
    await requireGrant(options, binding, writeFacts, binding.scopeId, writers!);
  } catch (error) {
    if (error instanceof MaintenanceRootRefused)
      throw error;
    const failure = { cause: logCauseSchema.parse(error) };
    if (error instanceof MemberAccessRefused || error instanceof PayingGroupRefused ||
        error instanceof MemoryRefused) {
      throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied, failure);
    }
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable, failure);
  }
  try {
    const fresh = await authorityFence(options.store, performance.now(), subjects,
      Infinity, positions);
    await fresh();
    return fresh;
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable, failure);
  }
}

/** Use a ready computer only while nobody has taken control of it. */
async function computerChoice(options: MemoryOptions, assistantId: string)
{
  const deadline = performance.now() + accessReadMs;
  /** Keep the position so the final check can detect a change of computer. */
  function takeComputer(summary: ReturnType<typeof computerSummary.empty>, sequence: number)
  {
    return { lifecycle: summary.lifecycle, control: summary.control, sequence };
  }
  const computer = await readStreamSummary(options.store, options.silo,
    `computer-${assistantId}`, computerSummary, deadline, takeComputer);
  const ready = readyComputer.safeParse(computer.lifecycle?.event.data);
  if (computer.lifecycle?.event.type !== computerReady || computer.control ||
      !ready.success || ready.data.assistantId !== assistantId) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  return { ...ready.data, sequence: computer.sequence };
}

/** Verify the maintenance model, price and credential before committing an allowance. */
async function selectedProvider(
  options: MemoryOptions,
  binding: Binding,
  secrets: ProviderSecrets | undefined,
)
{
  const selected = await providerTurnAdmission(options.store, options.silo,
    binding.assistantId, performance.now() + accessReadMs);
  const choice = selected.choice;
  const model = modelForTask(maintenanceBudgetTask);
  if (!selected.enabled || selected.draining || !choice ||
      choice.state !== ProviderBindingState.Active) {
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable);
  }
  if (!isActiveModel(choice.model)) {
    throw new MaintenanceRootRefused(MaintenanceReason.PriceUnavailable);
  }
  if (choice.model !== model) {
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable);
  }
  let provider: Awaited<ReturnType<typeof decisionProvider>>;
  const providerSubject = `provider-${choice.providerId}`;
  const providerPosition = await options.store.head(providerSubject,
    performance.now() + accessReadMs);
  try {
    provider = await decisionProvider(options.store, options.silo,
      choice, performance.now() + accessReadMs, providerPosition);
    await provider.credential(secrets, performance.now() + accessReadMs);
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable, failure);
  }
  return { choice, model, provider, providerSubject, providerPosition };
}

/** Require a published policy that still permits free corrections. */
async function correctionPolicy(options: MemoryOptions)
{
  const policySubject = `mcp-${memoryPolicyServerId}`;
  const policyPosition = await options.store.head(policySubject,
    performance.now() + accessReadMs);
  let policy: Awaited<ReturnType<typeof readToolPolicy>>;
  try {
    policy = await readToolPolicy(options.store, options.silo, memoryPolicyServerId,
      performance.now() + accessReadMs);
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable, failure);
  }
  /** Reject paid or unreviewed corrections even when other tools are allowed. */
  function allowsCorrection(tool: typeof policy.tools[number])
  {
    return tool.name === MemoryTool.Correct && tool.reviewed && tool.mode === ToolMode.Allow &&
      tool.costCents === 0;
  }
  if (!policy.published || !policy.tools.some(allowsCorrection)) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  }
  return { policySubject, policyPosition };
}

/** Give retries of this nightly batch the same turn while pinning its provider and payer. */
function rootBinding(
  options: MemoryOptions,
  intent: Intent,
  binding: Binding,
  computer: Awaited<ReturnType<typeof computerChoice>>,
  route: Awaited<ReturnType<typeof selectedProvider>>,
)
{
  const { model, choice } = route;
  const identity = [options.silo, intent.scopeId, intent.nightId, intent.batchKey];
  const conversationId = digestIdentity([...identity, 'session']);
  const turnId = digestIdentity([...identity, 'turn']);
  const threadId = digestIdentity([...identity, 'thread']);
  const maintenance = {
    scopeId: intent.scopeId,
    nightId: intent.nightId,
    batchKey: intent.batchKey,
    inputRevision: intent.inputRevision,
    task: maintenanceBudgetTask,
    model,
    providerId: choice.providerId,
    bindingSequence: choice.bindingSequence,
    priceTableId,
  } as const;
  return {
    requesterId: binding.memberId,
    assistantId: binding.assistantId,
    payingGroupId: binding.payingGroupId,
    conversationId,
    turnId,
    threadId,
    computerId: computer.computerId,
    generation: computer.generation,
    allowanceCents: nightlyAllowanceCents,
    maintenance,
  };
}

/** Check the provider, Computer and installation before starting the short access check. */
async function prepareEvidence(
  options: MemoryOptions,
  binding: Binding,
  admission: MaintenanceAdmission,
)
{
  const route = await selectedProvider(options, binding, admission.secrets);
  const computer = await computerChoice(options, binding.assistantId);
  const policy = await correctionPolicy(options);
  let qualification: Awaited<ReturnType<MaintenanceAdmission['qualification']>>;
  try {
    qualification = await admission.qualification(options.silo);
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable, failure);
  }
  const fresh = await accessPreparation(options, binding, route.model);
  return { route, computer, policy, qualification, fresh };
}

/** Recheck access and the chosen provider inside the budget queue. */
async function confirmRootEvidence(
  options: MemoryOptions,
  intent: Intent,
  binding: Binding,
  scopePosition: number,
  evidence: Awaited<ReturnType<typeof prepareEvidence>>,
)
{
  const { route, computer, policy, qualification, fresh } = evidence;
  try {
    qualification.confirm();
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable, failure);
  }
  try {
    await fresh();
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable, failure);
  }
  const currentPolicyPosition = await options.store.head(policy.policySubject, fresh.deadline);
  if (currentPolicyPosition !== policy.policyPosition) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  const current = await providerTurnAdmission(options.store, options.silo,
    binding.assistantId, fresh.deadline);
  if (!isDeepStrictEqual(current.choice, route.choice) || !current.enabled || current.draining) {
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable);
  }
  try {
    await route.provider.confirm(fresh.deadline);
  } catch (cause) {
    const failure = { cause: logCauseSchema.parse(cause) };
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable, failure);
  }
  const currentProviderPosition = await options.store.head(route.providerSubject, fresh.deadline);
  if (currentProviderPosition !== route.providerPosition) {
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable);
  }
  const computerPosition = await options.store.head(`computer-${binding.assistantId}`,
    fresh.deadline);
  if (computerPosition !== computer.sequence) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  const currentScopePosition = await options.store.head(`scope-${intent.scopeId}`,
    fresh.deadline);
  if (currentScopePosition !== scopePosition) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
}

/** Record the agreed one-euro allowance only while access and provider checks remain valid. */
export async function admitMaintenanceRoot(
  options: MemoryOptions,
  intent: Intent,
  binding: Binding,
  scopePosition: number,
  admission: MaintenanceAdmission,
)
{
  const { actor } = admission;
  if (actor.store !== options.store || actor.silo !== options.silo ||
      binding.acceptedCapCents !== nightlyAllowanceCents ||
      intent.acceptedCapCents !== nightlyAllowanceCents) {
    throw new MaintenanceRootRefused(MaintenanceReason.BudgetUnavailable);
  }
  if (!admission.managedCalls) {
    throw new MaintenanceRootRefused(MaintenanceReason.ProviderUnavailable);
  }
  const evidence = await prepareEvidence(options, binding, admission);
  const { route, computer, fresh } = evidence;
  const root = rootBinding(options, intent, binding, computer, route);
  /** Keep the original access deadline while waiting for the budget writer. */
  async function confirm()
  {
    await confirmRootEvidence(options, intent, binding, scopePosition, evidence);
  }
  try {
    const saved = await actor.setRootAllowance(root, confirm, fresh.deadline);
    return { rootId: saved.rootId, model: route.model, providerId: route.choice.providerId,
      allowanceCents: saved.allowanceCents };
  } catch (error) {
    if (error instanceof MaintenanceRootRefused)
      throw error;
    if (error instanceof RootBudgetRefused) {
      const failure = { cause: error };
      throw new MaintenanceRootRefused(MaintenanceReason.BudgetUnavailable, failure);
    }
    throw error;
  }
}
