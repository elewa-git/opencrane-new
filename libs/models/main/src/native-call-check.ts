/** @file Check delegated model calls before spending and keep public native calls disabled. */

import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';

import { nativeDelegationTask } from '@opencrane/events-computers/delegation';
import { readStreamSummary } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Binding } from '@opencrane/authz/client';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import {
  requireCurrentComputer,
  requireTurnDelegation,
} from '@opencrane/authz/checks/turn-binding-check';
import { priceTableId } from '@opencrane/models-pricing';

import {
  admissions, descendantAccess, readDescendantAgreement, requireParent, requireRoot,
  requireRootActivity, requireSavedAdmission,
} from './admission/descendant-admission.ts';
import { decisionActivity } from './decision-activity.ts';
import type {
  Computer, NativeReservation, NativeTurn, SignedTurn,
} from './native-call.types.ts';
import type { BudgetActor } from './budgets/actor.ts';
import { requestSchema } from './admission/model-request.ts';
import { grantModelCall } from './call-retry.ts';

const claimsRefusedMessage = 'Descendant claim refused';
const recordRefusedMessage = 'Descendant record refused';
const requestRefusedMessage = 'Descendant request refused';

type Start = ReturnType<typeof computerTurnStartedDataSchema.parse>;
type Descendant = Extract<Start, { task: typeof nativeDelegationTask }>;

/** Deny an otherwise valid delegated call until native delivery is enabled. */
export class NativeDelegationDisabled extends Error
{
  /** Keep the public refusal independent of the claims that were checked. */
  constructor()
  {
    super('Native delegation is disabled');
  }
}

/** Match the signed turn and current Computer with the original saved delegation. */
function requireClaims(computer: Computer, turn: SignedTurn, binding: Descendant)
{
  const expected = { turn: binding.turnId, thread: binding.threadId,
    conversation: binding.conversationId, requester: binding.requesterId,
    assistant: binding.assistantId, task: binding.task, model: binding.model,
    providerId: binding.providerId, bindingSequence: binding.bindingSequence,
    sharingClass: binding.sharingClass };
  const fields = ['turn', 'thread', 'conversation', 'requester', 'assistant', 'task',
    'model', 'providerId', 'bindingSequence', 'sharingClass'] as const;
  for (const field of fields) {
    if (turn[field] !== expected[field]) {
      throw new Error(claimsRefusedMessage);
    }
  }
  if (computer.assistant !== binding.assistantId || computer.computer !== binding.computerId ||
      computer.generation !== binding.generation) {
    throw new Error(claimsRefusedMessage);
  }
  if (!binding.scopes.models.includes(turn.model)) {
    throw new Error('Descendant model scope refused');
  }
}

/** Check saved identity, root activity and current access before refusing native calls. */
export async function checkNativeCall(store: EventStore, access: Binding,
  checked: NativeTurn): Promise<void>
{
  const { turn } = checked;
  requireTurnDelegation(turn);
  if (turn.task !== nativeDelegationTask)
    return;
  await prepareNativeCall(store, access, checked);
  throw new NativeDelegationDisabled();
}

/** Recheck the original turn, its delegation chain and current access within one deadline. */
async function prepareNativeCall(store: EventStore, access: Binding, checked: NativeTurn)
{
  const { computer, turn, computerSequence, started, deadline } = checked;
  requireTurnDelegation(turn);
  if (turn.task !== nativeDelegationTask) {
    throw new Error(claimsRefusedMessage);
  }
  const silo = access.silo;
  const delegationId = turn.delegation.at(-1)!;
  const agreement = await readDescendantAgreement(store, silo, computer.assistant,
    delegationId, deadline);
  const binding = computerTurnStartedDataSchema.parse(agreement.admission.event.data);
  if (binding.task !== nativeDelegationTask) {
    throw new Error(recordRefusedMessage);
  }
  requireClaims(computer, turn, binding);
  /** Keep a separate copy while later Computer records are being applied. */
  function take(summary: Parameters<typeof requireRoot>[0])
  {
    return structuredClone(summary);
  }
  const summary = await readStreamSummary(store, silo, `computer-${computer.assistant}`,
    admissions, deadline, take);
  const saved = summary.descendants.get(delegationId);
  if (!saved || saved.closed)
    throw new Error(recordRefusedMessage);
  requireSavedAdmission(agreement.admission, saved.start.event);
  requireRoot(summary, binding);
  requireParent(summary, binding);
  const chain = [binding.requesterId];
  if (binding.parentDelegationId) {
    await readDescendantAgreement(store, silo, computer.assistant,
      binding.parentDelegationId, deadline);
    chain.push(binding.parentDelegationId);
  }
  chain.push(binding.delegationId);
  if (!isDeepStrictEqual(turn.delegation, chain)) {
    throw new Error('Descendant ancestry refused');
  }
  // Read the root's activity, because a child cannot outlive its root turn.
  const activity = await decisionActivity(store, silo, binding.assistantId,
    binding.conversationId, binding.rootTurnId, deadline);
  requireCurrentComputer(activity.computer.lifecycle, computerSequence);
  requireRootActivity(activity, binding, summary.computer.lifecycle);
  const timing = { deadline, started };
  const fresh = await descendantAccess(store, access, binding, activity, timing);
  return { binding, fresh };
}

/** Recover one internal call's permit and decision, then admit its send once. */
export async function reserveNativeCall(actor: BudgetActor, store: EventStore, access: Binding,
  checked: NativeTurn, reservation: NativeReservation)
{
  const { turn } = checked;
  const { raw, callId, allow } = reservation;
  if (actor.silo !== access.silo) {
    throw new Error(claimsRefusedMessage);
  }
  const body = nativeRequest(raw);
  if (body.model !== turn.model) {
    throw new Error(requestRefusedMessage);
  }
  const { binding, fresh } = await prepareNativeCall(store, access, checked);
  const call = { model: binding.model!, priceTableId, providerId: binding.providerId,
    bindingSequence: binding.bindingSequence, computerId: binding.computerId,
    generation: binding.generation, assistantId: binding.assistantId,
    requesterId: binding.requesterId, conversationId: binding.conversationId,
    turnId: binding.turnId, threadId: binding.threadId, payingGroupId: binding.payingGroupId,
    contextDigest: binding.delegationId, requestId: randomUUID() };
  const rootTurn = { turnId: binding.rootTurnId, threadId: binding.rootThreadId };
  // Accept identity only from an internal verified call. Bridge delivery remains disabled.
  // Save a wall-clock expiry because a restarted writer has a different monotonic clock.
  const accessExpiresAt = Date.now() + Math.floor(fresh.deadline - performance.now());
  const native = { callId, rootId: binding.rootId, rootTurn, accessExpiresAt };
  return grantModelCall(actor, call, raw, fresh, undefined, allow, native);
}

/** Validate a native request without exposing its contents in a refusal. */
function nativeRequest(raw: string)
{
  try {
    return requestSchema.parse(JSON.parse(raw));
  } catch {
    // Keep request contents out of errors, including malformed JSON and extra fields.
    throw new Error(requestRefusedMessage);
  }
}
