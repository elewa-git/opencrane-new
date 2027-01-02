/**
 * @file Check each model call against the run it belongs to before the call starts or is sent.
 *
 * The budget actor uses these checks for every paid call. They also decide whether a repeated
 * call may continue, because a second send could be charged twice.
 */
import type { AppendBudgetChange } from '@opencrane/budgets-writer/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { history } from '@opencrane/event-store/event-history';
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';
import type { budgetCallDispatchAdmittedDataSchema }
  from '@opencrane/events-budgets-records/reservations';
import { budgetStopId, exceededReasons } from '@opencrane/budgets-replay/active-stops';
import { chatGptPlan, requireDispatchReservation } from '@opencrane/budgets-reservations/dispatch';
import type { BudgetState, ModelCall } from '@opencrane/budgets-replay/types';

import type { CallRetry } from './models/call-retry.model.ts';
import type { Root } from './models/root.model.ts';
import {
  requireAllowance, RootBudgetRefused, rootTotals, stopRootAtCeiling, turnRootId,
} from './root-allowance.procedure.ts';

type Reservation = BudgetState['reservations'][number];

/**
 * Recover the run from the saved call when an older dispatch request omits its run identifier.
 */
function bindDispatchRoot(state: BudgetState,
  input: z.infer<typeof budgetCallDispatchAdmittedDataSchema>) {
  if (input.rootId !== undefined || input.reservationId === undefined) {
    return input;
  }
  /** Find the original call by its unique reservation so another turn cannot supply the run. */
  function matchesCall(call: BudgetState['reservations'][number]) {
    return call.id === input.reservationId;
  }
  // Preserve internal callers made before dispatch records carried the call's root.
  const rootId = state.reservations.find(matchesCall)?.rootId;
  if (rootId === undefined) {
    return input;
  }
  return { ...input, rootId };
}
/**
 * Verify the requester, payer, assistant and computer against the original turn. Require a fresh
 * access check when a child relies on that turn.
 */
async function checkRootBinding(state: BudgetState, call: ModelCall,
  rootId: string | undefined,
  rootTurn?: Pick<ModelCall, 'turnId' | 'threadId'>, fresh?: () => Promise<void>) {
  // Keep the child's own identifiers on the call when checking its native root.
  if (rootTurn !== undefined) {
    if (!fresh) {
      throw new Error('Descendant access check required');
    }
    await fresh();
  }
  const rootCall = rootTurn === undefined ? call :
    { ...call, turnId: rootTurn.turnId, threadId: rootTurn.threadId };
  /** Find the original turn so a child call shares its parent’s spending limit. */
  function matchesTurn(root: Root) {
    return root.conversationId === rootCall.conversationId && root.turnId === rootCall.turnId;
  }
  const root = state.roots.find(matchesTurn);
  if (!root && rootId === undefined) return undefined;
  if (!root || root.rootId !== rootId) throw new Error('Root binding conflict');
  const fields = ['requesterId', 'threadId', 'assistantId', 'computerId', 'generation',
    'payingGroupId'] as const;
  for (const field of fields) {
    if (root[field] !== rootCall[field]) throw new Error('Root binding conflict');
  }
  if (root.stop) {
    throw new RootBudgetRefused(root.stop.reason, rootTotals(state, root.rootId).availableCents);
  }
  return root;
}

/** Check the run’s remaining allowance before accepting a paid call bound to that run. */
export async function checkRootReservation(state: BudgetState, call: ModelCall,
  rootId: string | undefined, rootTurn?: Pick<ModelCall, 'turnId' | 'threadId'>,
  fresh?: () => Promise<void>) {
  const root = await checkRootBinding(state, call, rootId, rootTurn, fresh);
  if (root) requireAllowance(state, root);
  return root;
}

/** Recheck the run just before sending. On refusal ask the caller to close the unused permit. */
export async function checkRootDispatch(state: BudgetState,
  input: z.infer<typeof budgetCallDispatchAdmittedDataSchema>, now: Date,
  fresh: () => Promise<void>, append: AppendBudgetChange, release: (id: string) => Promise<void>,
  admittedAt: number | undefined, rootTurn?: Pick<ModelCall, 'turnId' | 'threadId'>) {
  // Order Stop and dispatch in the actor queue, after checking current access.
  try {
    return await checkRootGrant(state, input.modelCall, input.rootId, now, fresh,
      append, admittedAt, rootTurn, input.reservationId !== undefined);
  } catch (error) {
    // Release only through the existing proof that no send or usage was recorded.
    if (input.reservationId !== undefined) {
      await release(input.reservationId);
    }
    throw error;
  }
}

/**
 * Apply stops in the order they were saved. When earlier usage blocks a paid call, stop the run
 * before refusing the call.
 */
export async function checkRootGrant(state: BudgetState, call: ModelCall,
  rootId: string | undefined, now: Date, fresh: (() => Promise<void>) | undefined, append: AppendBudgetChange,
  admittedAt: number | undefined, rootTurn?: Pick<ModelCall, 'turnId' | 'threadId'>,
  paid = false) {
  const turnRoot = turnRootId(state, call.conversationId, rootTurn?.turnId ?? call.turnId);
  if (rootId === undefined && turnRoot === undefined) {
    return admittedAt;
  }
  await fresh?.();
  const check = paid ? checkRootReservation : checkRootBinding;
  const root = await check(state, call, rootId, rootTurn, fresh);
  if (!root) return admittedAt;
  let stopId = budgetStopId(state, call, now, root.position);
  if (stopId === undefined && paid) {
    const reasons = exceededReasons(state, call, now);
    if (reasons.length > 0) {
      const work = { conversationId: call.conversationId, turnId: call.turnId };
      const exhaustion = { reasons, work };
      await append('budget.exhausted', exhaustion);
      stopId = budgetStopId(state, call, now, root.position);
    }
  }
  if (stopId !== undefined) {
    await stopRootAtCeiling(state, root, stopId, append);
  }
  return root.position;
}

/** Turn ids can repeat across chats. A fresh request id must still keep the same payer. */
function sameTurn(first: ModelCall, second: ModelCall) {
  return first.conversationId === second.conversationId && first.turnId === second.turnId;
}

/** Check that the call still matches its saved permit and has never been cleared for sending. */
export function checkDispatchBinding(state: BudgetState,
  parsed: z.infer<typeof budgetCallDispatchAdmittedDataSchema>) {
  const input = bindDispatchRoot(state, parsed);
  /**
   * Detect repeated sends by either the call or the permit, even if the other identifier has
   * changed.
   */
  function matchesDispatch(saved: BudgetState['dispatches'][number]) {
    return saved.callId === input.callId ||
      (input.reservationId !== undefined && saved.reservationId === input.reservationId);
  }
  if (state.dispatches.some(matchesDispatch)) {
    throw new Error('Call already admitted; no further send permission');
  }
  // An organisation reservation can arrive while the personal grant is being renewed.
  if (input.modelCall.model === chatGptPlan) {
    for (const { call } of state.reservations) {
      if (sameTurn(call, input.modelCall)) throw new CallRetryRefused();
    }
  }
  requireDispatchReservation(state, input);
  return input;
}

/**
 * Check for a saved send permission before deciding that an expired call never reached the
 * provider.
 */
export function wasAdmitted(state: BudgetState, reservationId: string) {
  /**
   * Match the permission to the original permit so another call cannot count as evidence of a
   * send.
   */
  function matchesDispatch(saved: BudgetState['dispatches'][number]) {
    return saved.reservationId === reservationId;
  }
  return state.dispatches.some(matchesDispatch);
}

/** Report that a repeated call may already have reached the provider or differs from the first. */
export class CallRetryRefused extends Error {
  /**
   * Use one refusal message for invalid retries so private details about the original call stay
   * hidden.
   */
  constructor() {
    super('Model call retry refused');
  }
}

/** A personal send may have reached the provider even if its reply never arrived. */
export function requireOrganisationTurn(state: BudgetState, call: ModelCall) {
  for (const { modelCall } of state.dispatches) {
    if (modelCall.model === chatGptPlan && sameTurn(modelCall, call)) {
      throw new CallRetryRefused();
    }
  }
}

/**
 * Recover the original identifier only for an exact retry with no evidence of a send. Refuse
 * expired or uncertain calls to avoid a second charge.
 */
export async function retryReservation(state: BudgetState, call: ModelCall,
  rootId: string | undefined, retry: CallRetry | undefined,
  hasEvidence: (reservation: Reservation) => Promise<boolean>, fresh?: () => Promise<void>) {
  if (retry === undefined) {
    return undefined;
  }
  if (rootId === undefined || call.requestId === undefined) {
    throw new CallRetryRefused();
  }
  /** Find the first attempt by its retry digest before comparing its request body and run. */
  function matchesRetry(saved: Reservation) {
    return saved.retryDigest === retry?.retryDigest;
  }
  const saved = state.reservations.find(matchesRetry);
  if (!saved) {
    return undefined;
  }
  const originalCall = { ...call, requestId: saved.call.requestId };
  const bindingMatches = saved.rootId === rootId && saved.bodyDigest === retry.bodyDigest &&
    isDeepStrictEqual(saved.call, originalCall);
  if (!bindingMatches || saved.settledCents !== undefined || saved.expired || saved.outcomeUnknown) {
    throw new CallRetryRefused();
  }
  await fresh?.();
  if (await hasEvidence(saved)) {
    throw new CallRetryRefused();
  }
  return saved.id;
}

/** Treat a recorded outcome or security alert as evidence that a repeat send may be unsafe. */
export async function hasCallEvidence(store: EventStore, silo: string, reservationId: string) {
  const effects = await history(store, `effect-${reservationId}`, silo);
  const security = await history(store, `security-${reservationId}`, silo);
  return effects.length > 0 || security.length > 0;
}
