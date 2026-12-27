/** @file Confirm eligibility for one spending limit before asking Models for the allowance. */
import { isDeepStrictEqual } from 'node:util';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { grantStream } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { MaintenanceReason } from '@opencrane/events-memory-records';
import { memoryPolicyServerId } from '@opencrane/events-memory-recall/server';
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import { maintenanceBudgetTask } from '@opencrane/events-budgets/roots';
import { sha256HexOfJson as digestIdentity } from '@opencrane/events-digest';
import { readFacts, writeFacts } from '@opencrane/events-grants/changes';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { providerTurnAdmission } from '@opencrane/models-providers-turns';
import { RootBudgetRefused } from '@opencrane/budgets-root/allowance';
import { priceTableId } from '@opencrane/models-pricing';
import { logCauseSchema } from '@opencrane/observability-sanitisation';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { groupMembership, PayingGroupRefused } from '@opencrane/people-access/paying-group';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import type { MaintenanceAdmission } from './maintenance-root.types.ts';
import { MaintenanceRootRefused } from './maintenance-refusal.logic.ts';
import type { Binding, Intent } from './models/nightly-access.model.ts';
import { requireAssistantAccess, requireGrant } from './nightly-grants.procedure-step.ts';
import {
  accessReadMs, computerChoice, correctionPolicy, selectedProvider,
} from './nightly-route.procedure-step.ts';

const nightlyAllowanceCents = 100;

/** Keep the last checked position, including zero for an empty stream. */
function lastPosition(rows: StoredEvent[]): number
{
  return rows.at(-1)?.sequence ?? 0;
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
