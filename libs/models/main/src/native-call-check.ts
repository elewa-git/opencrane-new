import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { readStreamSummary } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Binding } from '@opencrane/authz/client';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { admissions, descendantAccess, readDescendantAgreement, requireParent, requireRoot,
  requireRootActivity, requireSavedAdmission } from './admission/descendant-admission.ts';
import { decisionActivity } from './decision-activity.ts';
import { requireCurrentComputer, requireTurnDelegation } from '@opencrane/authz/checks/turn-binding-check';
import type { parseTurnToken } from './admission/decision-turn-token.ts';
import type { BudgetActor } from './budgets/actor.ts';
import { priceTableId } from '@opencrane/models-pricing';
import { requestSchema } from './admission/model-request.ts';
import { grantModelCall } from './call-retry.ts';

type Computer = { assistant: string; computer: string; generation: number };
type SignedTurn = ReturnType<typeof parseTurnToken>;
type Start = ReturnType<typeof computerTurnStartedDataSchema.parse>;
type Descendant = Extract<Start, { task: 'native_descendant' }>;

export class NativeDelegationDisabled extends Error {
  constructor() {
    super('Native delegation is disabled');
  }
}

function requireClaims(computer: Computer, turn: SignedTurn, binding: Descendant) {
  const expected = { turn: binding.turnId, thread: binding.threadId,
    conversation: binding.conversationId, requester: binding.requesterId,
    assistant: binding.assistantId, task: binding.task, model: binding.model,
    providerId: binding.providerId, bindingSequence: binding.bindingSequence,
    sharingClass: binding.sharingClass };
  const fields = ['turn', 'thread', 'conversation', 'requester', 'assistant', 'task',
    'model', 'providerId', 'bindingSequence', 'sharingClass'] as const;
  for (const field of fields) {
    if (turn[field] !== expected[field]) {
      throw new Error('Descendant claim refused');
    }
  }
  if (computer.assistant !== binding.assistantId || computer.computer !== binding.computerId ||
      computer.generation !== binding.generation) {
    throw new Error('Descendant claim refused');
  }
  if (!binding.scopes.models.includes(turn.model)) {
    throw new Error('Descendant model scope refused');
  }
}

/** Check saved identity, root activity and current access before refusing native calls. */
export async function checkNativeCall(store: EventStore, access: Binding, computer: Computer,
  turn: SignedTurn, computerSequence: number, started: number, deadline: number): Promise<void> {
  requireTurnDelegation(turn);
  if (turn.task !== 'native_descendant') return;
  await prepareNativeCall(store, access, computer, turn, computerSequence, started, deadline);
  throw new NativeDelegationDisabled();
}

async function prepareNativeCall(store: EventStore, access: Binding, computer: Computer,
  turn: SignedTurn, computerSequence: number, started: number, deadline: number) {
  requireTurnDelegation(turn);
  if (turn.task !== 'native_descendant') {
    throw new Error('Descendant claim refused');
  }
  const silo = access.silo;
  const delegationId = turn.delegation.at(-1)!;
  const agreement = await readDescendantAgreement(store, silo, computer.assistant,
    delegationId, deadline);
  const binding = computerTurnStartedDataSchema.parse(agreement.admission.event.data);
  if (binding.task !== 'native_descendant') {
    throw new Error('Descendant record refused');
  }
  requireClaims(computer, turn, binding);
  function take(summary: Parameters<typeof requireRoot>[0]) {
    return structuredClone(summary);
  }
  const summary = await readStreamSummary(store, silo, `computer-${computer.assistant}`,
    admissions, deadline, take);
  const saved = summary.descendants.get(delegationId);
  if (!saved || saved.closed) throw new Error('Descendant record refused');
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
  const fresh = await descendantAccess(store, access, binding, activity, deadline, started);
  return { binding, fresh };
}

/** Recover one internal call's permit and decision, then admit its send once. */
export async function reserveNativeCall(actor: BudgetActor, store: EventStore, access: Binding,
  computer: Computer, turn: SignedTurn, computerSequence: number, started: number,
  deadline: number, raw: string, callId: string,
  allow: (reservationId: string, requestId: string) => Promise<string>) {
  if (actor.silo !== access.silo) {
    throw new Error('Descendant claim refused');
  }
  const body = nativeRequest(raw);
  if (body.model !== turn.model) {
    throw new Error('Descendant request refused');
  }
  const { binding, fresh } = await prepareNativeCall(store, access, computer, turn,
    computerSequence, started, deadline);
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

function nativeRequest(raw: string) {
  try {
    return requestSchema.parse(JSON.parse(raw));
  } catch {
    // Keep request contents out of errors, including malformed JSON and extra fields.
    throw new Error('Descendant request refused');
  }
}
