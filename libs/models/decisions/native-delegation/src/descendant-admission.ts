/** @file Recheck delegated turns against saved Computer, conversation and payer records. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import {
  ComputerTurnEventType,
  DelegationDataClass,
  DelegationEventType,
  nativeDelegationTask,
} from '@opencrane/events-computers/delegation';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import type { tokenVerifier } from '@opencrane/auth-tokens';
import type { Binding } from '@opencrane/authz/client';
import { decisionAuthorityFence, currentAuthority } from '@opencrane/authz-checks/authority';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { parseEventByType } from '@opencrane/events/parse';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { invalidStoredEventMessage, type StoredEvent } from '@opencrane/event-store/contract';
import { readDecisionGrants } from '@opencrane/authz-grants/decisions';
import { groupMembership } from '@opencrane/people-access/paying-group';
import { sharedAdmissionAccess } from '@opencrane/people-access/shared-admission';
import { history } from '@opencrane/event-store/event-history';
import { data } from '@opencrane/events-envelope/fields';
import { requireDescendantAllowance } from '@opencrane/budgets-stops/turn';

import { decisionActivity } from '@opencrane/models-decisions-activity';
import type { AdmissionSummary, Descendant, DescendantTiming } from './native-call.types.ts';
import {
  admissionConflictMessage,
  admissions,
  descendantAdmission,
  invalidDescendantMessage,
} from './descendant-history.logic.ts';
import { requireParentAndLimits, requireRoot, requireRootActivity } from './descendant.logic.ts';

const admissionUnavailableMessage = 'Descendant admission unavailable';
const descendantClosedMessage = 'Descendant is closed';
const personalPayer = 'personal-default';
const admissionDeadlineMs = 10_000;
const admissionAttempts = 10;
const maximumLifetimeSeconds = 120;

const decisionSchema = z.object({ typ: z.literal(descendantAdmission), silo: z.string(),
  binding: computerTurnStartedDataSchema });

/** Keep the id stable for one silo, computer generation, root, spawn and thread. */
export function descendantId(silo: string, binding: Pick<Descendant,
  'rootId' | 'computerId' | 'generation' | 'spawnItemId' | 'threadId'>)
{
  const identity = [silo, binding.rootId, binding.computerId, binding.generation,
    binding.spawnItemId, binding.threadId];
  return sha256HexOfJson(identity);
}

/** Check the signed decision against its silo, lifetime and delegation id. */
async function verifyAdmissionDecision(access: Binding,
  verifier: ReturnType<typeof tokenVerifier>, signedDecision: string)
{
  const claims = await verifier.verify(signedDecision, 'delegation-admission');
  const decision = decisionSchema.parse(claims);
  const binding = decision.binding;
  if (decision.silo !== access.silo || binding.task !== nativeDelegationTask ||
      claims.exp! - claims.iat! > maximumLifetimeSeconds ||
      claims.jti !== descendantId(access.silo, binding) || claims.jti !== binding.delegationId) {
    throw new Error('Descendant decision refused');
  }
  return binding;
}

/** Save both admission records without granting call or spending authority. */
export async function admitDescendant(store: EventStore, access: Binding,
  verifier: ReturnType<typeof tokenVerifier>, signedDecision: string)
{
  const deadline = performance.now() + admissionDeadlineMs;
  const binding = await verifyAdmissionDecision(access, verifier, signedDecision);
  const subject = `computer-${binding.assistantId}`;
  for (let attempt = 0; attempt < admissionAttempts && performance.now() < deadline; attempt++) {
    /** Keep the computer history and its position together for the conditional write. */
    function take(summary: AdmissionSummary, sequence: number)
    {
      return { summary: structuredClone(summary), sequence };
    }
    const facts = await readStreamSummary(store, access.silo, subject, admissions, deadline, take);
    const existing = facts.summary.descendants.get(binding.delegationId);
    if (existing?.closed) {
      throw new Error(descendantClosedMessage);
    }
    const start = await readDelegationStart(store, binding.delegationId, deadline);
    if (existing && !isDeepStrictEqual(existing.binding, binding)) {
      throw new Error(admissionConflictMessage);
    }
    requireRoot(facts.summary, binding);
    if (!existing) {
      requireParentAndLimits(facts.summary, binding);
    }
    const activity = await decisionActivity(store, access.silo, binding.assistantId,
      binding.conversationId, binding.rootTurnId, deadline);
    requireRootActivity(activity, binding, facts.summary.computer.lifecycle);
    const timing = { deadline };
    const fresh = await descendantAccess(store, access, binding, activity, timing);
    if (existing) {
      return saveDelegationStart(store, existing.start, start, fresh.deadline);
    }
    const event = serverEvent({ id: binding.delegationId, commandId: binding.delegationId,
      silo: access.silo, subject, type: ComputerTurnEventType.Started,
      principal: { kind: PrincipalKind.System, id: EventSource.Server },
      data: binding });
    // Check the same computer position on every replica. A conflict repeats every check.
    const command = { event, expectedSequence: facts.sequence, historyChecked: true as const,
      deadline: fresh.deadline };
    const saved = await store.append(command);
    if (saved.status === AppendStatus.Appended) {
      // Read the saved event because duplicate recovery may return another replica's admission.
      const stored = await readEventAt(store, subject, saved.sequence, deadline);
      requireSavedAdmission(stored, event);
      await fresh();
      return saveDelegationStart(store, stored, start, fresh.deadline);
    }
    if (saved.status !== AppendStatus.Conflict) {
      throw new Error(admissionUnavailableMessage);
    }
  }
  throw new Error('Descendant admission contention or deadline');
}

/** Recheck access to the saved model and payer before admission or a native call. */
export async function descendantAccess(store: EventStore, access: Binding, binding: Descendant,
  activity: Awaited<ReturnType<typeof decisionActivity>>, timing: DescendantTiming)
{
  const { deadline, started } = timing;
  // Load spending history before the short access check, then read only later events.
  await requireDescendantAllowance(store, access.silo, binding, deadline);
  let confirmSharedAccess: Awaited<ReturnType<typeof sharedAdmissionAccess>> | undefined;
  if (binding.dataClass === DelegationDataClass.Shared) {
    confirmSharedAccess = await sharedAdmissionAccess(store, access.silo,
      activity.conversation, binding.requesterId, deadline);
  }
  const grants = await readDecisionGrants(store, access.silo, binding.model!, deadline);
  const subjects = [`member-${binding.requesterId}`, `assistant-${binding.assistantId}`];
  const authority = await decisionAuthorityFence(store, started ?? performance.now(), subjects,
    binding.requesterId, binding.assistantId, grants, deadline);
  /** Check spending on each pass until activity and permissions stop changing. */
  async function confirmAccess()
  {
    while (true) {
      const activityChanged = await activity.confirm(authority.deadline, false);
      const sharedAccessChanged = await confirmSharedAccess?.(authority.deadline);
      await requireDescendantAllowance(store, access.silo, binding, authority.deadline);
      const authorityChanged = await authority();
      if (!activityChanged && !sharedAccessChanged && !authorityChanged) {
        return;
      }
    }
  }
  const limits = { include: authority.include, head: authority.head, deadline: authority.deadline };
  const fresh = Object.assign(confirmAccess, limits);
  await currentAuthority(store, access, binding.requesterId, binding.assistantId,
    binding.conversationId, 'model', binding.model!, fresh, activity.conversation, grants);
  await requireSharedPayer(store, access.silo, binding, fresh.deadline);
  if (binding.payingGroupId !== personalPayer) {
    fresh.include(`team-${binding.payingGroupId}`);
    await groupMembership(store, access.silo, binding.requesterId, binding.payingGroupId,
      { binding: access, deadline: fresh.deadline });
  }
  await fresh();
  return fresh;
}

/** Find the saved start and check for a later close when the caller needs an open turn. */
async function readDelegationStart(store: EventStore, delegationId: string, deadline: number,
  requireOpen = false)
{
  try {
    let start: StoredEvent | undefined;
    for await (const row of store.readStream(`delegation-${delegationId}`, 1, deadline)) {
      if (!requireOpen)
        return row;
      // Refuse later records: this stream only starts a delegation and then ends it.
      if (start)
        throw new Error(descendantClosedMessage);
      start = row;
    }
    return start;
  } catch (error) {
    if (error instanceof Error && error.message === invalidStoredEventMessage) {
      // eslint-disable-next-line preserve-caught-error -- Keep stored event details out of refusals.
      throw new Error(admissionConflictMessage);
    }
    refuseAgreementRead();
  }
}
/** Report a failed read without exposing the saved computer or delegation details. */
function refuseAgreementRead(): never
{
  throw new Error('Delegation agreement unavailable');
}

/** Tie the delegated start to the exact position of the computer admission. */
function delegationStartEvent(admission: StoredEvent)
{
  const parsed = computerTurnStartedDataSchema.safeParse(admission.event.data);
  if (!parsed.success || parsed.data.task !== nativeDelegationTask) {
    throw new Error(invalidDescendantMessage);
  }
  // Copy only the delegation fields from the saved computer admission.
  const { task, model, providerId, bindingSequence, executionMode, ...binding } = parsed.data;
  const computerAdmission = { eventId: admission.event.id, position: admission.sequence };
  const data = { ...binding, version: 1, computerAdmission };
  const id = `delegation-start:${binding.delegationId}`;
  return { ...admission.event, id, commandId: id, subject: `delegation-${binding.delegationId}`,
    type: DelegationEventType.Started, time: new Date().toISOString(), data };
}

/** Use an empty stream for a first start and compare the saved record on a retry. */
async function saveDelegationStart(store: EventStore, admission: StoredEvent,
  existing: StoredEvent | undefined, deadline: number)
{
  const event = delegationStartEvent(admission);
  let start = existing;
  if (!start) {
    // Require an empty stream even after NATS has forgotten a duplicate command.
    const command = { event, expectedSequence: 0, historyChecked: true as const, deadline };
    const saved = await store.append(command);
    if (saved.status !== AppendStatus.Appended && saved.status !== AppendStatus.Conflict) {
      throw new Error('Delegation start unavailable');
    }
    start = await readDelegationStart(store, event.data.delegationId, deadline);
  }
  requireSavedAdmission(start, event);
  return { admission, start };
}

/** Read matching records only. Callers must still check root, access and spending rules. */
export async function readDescendantAgreement(store: EventStore, silo: string,
  assistantId: string, delegationId: string, deadline = performance.now() + admissionDeadlineMs)
{
  /** Copy just this delegation so later events cannot change the record being checked. */
  function take(summary: AdmissionSummary)
  {
    return structuredClone(summary.descendants.get(delegationId));
  }
  const saved = readStreamSummary(store, silo, `computer-${assistantId}`, admissions, deadline, take);
  const recorded = await saved.catch(refuseAgreementRead);
  if (!recorded || recorded.closed) {
    throw new Error('Descendant admission missing or closed');
  }
  const admission = recorded.start;
  const event = delegationStartEvent(admission);
  const start = await readDelegationStart(store, delegationId, deadline, true);
  requireSavedAdmission(start, event);
  return { admission, start };
}

/** Reject a different admission even when it carries the same command id. */
export function requireSavedAdmission(stored: StoredEvent | undefined,
  proposed: StoredEvent['event']): asserts stored is StoredEvent
{
  if (!stored) {
    throw new Error(admissionUnavailableMessage);
  }
  const saved = stored.event;
  if (!parseEventByType(saved).success || saved.id !== proposed.id ||
      saved.commandId !== proposed.commandId || saved.silo !== proposed.silo ||
      saved.subject !== proposed.subject || saved.type !== proposed.type ||
      saved.source !== proposed.source || !isDeepStrictEqual(saved.principal, proposed.principal) ||
      !isDeepStrictEqual(saved.data, proposed.data)) {
    throw new Error(admissionConflictMessage);
  }
}

/** Require the team assistant’s original payer before checking group membership. */
async function requireSharedPayer(store: EventStore, silo: string,
  binding: Descendant, deadline: number)
{
  if (binding.dataClass !== DelegationDataClass.Shared) {
    return;
  }
  const rows = await history(store, `assistant-${binding.assistantId}`, silo, deadline);
  /** Find the record that first assigned a payer to the assistant. */
  function isCreation(row: StoredEvent)
  {
    return row.event.type === AssistantEventType.Created;
  }
  const created = rows.find(isCreation);
  if (!created || data(created.event)['kind'] !== AssistantKind.Team ||
      data(created.event)['payingGroupId'] !== binding.payingGroupId) {
    throw new Error('Shared payer binding mismatch');
  }
}
