import type { AppendBudgetChange } from '@opencrane/budgets-writer/types';
import { sha256HexOfJson } from '@opencrane/events/digest';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  budgetRootAllowanceSetDataSchema,
  type budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';
import type { budgetCallDispatchAdmittedDataSchema }
  from '@opencrane/events-budgets-records/reservations';
import { applyBudget, budgetStopId, exceededReasons } from '@opencrane/budgets-replay';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import { chatGptPlan, requireDispatchReservation } from '@opencrane/budgets-reservations/dispatch';
import { settledUnits, wholeCents } from '@opencrane/budgets-replay/totals';
import type { BudgetState, ModelCall } from '@opencrane/budgets-replay/types';
import { roundedCents } from '@opencrane/models-pricing';

type Root = BudgetState['roots'][number];
type Reservation = BudgetState['reservations'][number];
const allowanceInput = budgetRootAllowanceSetDataSchema.omit({ rootId: true });
type RefusalReason = z.infer<typeof budgetRootStoppedDataSchema>['reason'];
export class RootBudgetRefused extends Error {
  readonly reason: RefusalReason;
  readonly availableCents: number;
  /**
   * Carry the reason and remaining allowance so callers can distinguish an exhausted run from a
   * wider spending stop.
   */
  constructor(reason: RefusalReason, availableCents: number) {
    super('Root budget refused');
    this.reason = reason;
    this.availableCents = availableCents;
  }
}
/**
 * Give repeated attempts for the same installation, conversation and turn one stable run
 * identifier.
 */
function rootIdentity(silo: string, conversationId: string, turnId: string) {
  return sha256HexOfJson([silo, conversationId, turnId]);
}
/**
 * Add exact charges for the run before rounding the displayed total. Compare the unrounded usage
 * with the allowance.
 */
export function rootTotals(state: BudgetState, rootId: string) {
  const root = findRoot(state, rootId);
  let settled = 0n;
  for (const reservation of state.reservations) {
    if (reservation.rootId !== rootId) continue;
    settled += settledUnits(reservation);
  }
  const availableCents = Math.max(0, root.allowanceCents - wholeCents(settled));
  return { settledCents: roundedCents(settled), heldCents: 0, availableCents };
}
/** Require a previously saved run before reading its allowance or recording a stop. */
function findRoot(state: BudgetState, rootId: string) {
  /** Select the run whose allowance the caller is asking to inspect or stop. */
  function matches(root: Root) {
    return root.rootId === rootId;
  }
  const root = state.roots.find(matches);
  if (!root) throw new Error('Root binding conflict');
  return root;
}
/**
 * Attach one limit to the first turn of a run before any call starts. Accept a retry only if it
 * describes the same run and allowance.
 */
export async function setRootAllowance(state: BudgetState, silo: string, now: Date,
  raw: unknown, append: AppendBudgetChange) {
  const parsed = allowanceInput.safeParse(raw);
  if (!parsed.success) {
    throw new Error('Invalid root allowance');
  }
  const binding = parsed.data;
  if (binding.maintenance && binding.allowanceCents !== 100) {
    throw new Error('Invalid maintenance allowance');
  }
  const rootId = rootIdentity(silo, binding.conversationId, binding.turnId);
  const payload = { ...binding, rootId };
  /** Find any prior allowance for this turn so a retry cannot replace it with different terms. */
  function matches(root: Root) {
    return root.rootId === rootId;
  }
  const prior = state.roots.find(matches);
  if (prior) {
    const saved = budgetRootAllowanceSetDataSchema.strip().parse(prior);
    if (!isDeepStrictEqual(saved, payload)) throw new Error('Root binding conflict');
    return prior;
  }
  for (const reservation of state.reservations) {
    if (reservation.call.conversationId === binding.conversationId &&
        reservation.call.turnId === binding.turnId) {
      throw new Error('Root binding conflict');
    }
  }
  if (budgetStopId(state, binding, now) !== undefined ||
      exceededReasons(state, binding, now).length > 0) {
    throw new RootBudgetRefused('ceiling_stop', 0);
  }
  await append('budget.root_allowance_set', payload);
  return findRoot(state, rootId);
}
/** Refuse the next paid call once earlier usage has consumed the run’s allowance. */
function requireAllowance(state: BudgetState, root: Root) {
  if (rootTotals(state, root.rootId).availableCents === 0) {
    throw new RootBudgetRefused('allowance_exhausted', 0);
  }
}
/** Check both the run’s own stop and the wider spending limits before starting work. */
export function requireRootStartCapacity(state: BudgetState, rootId: string, now: Date) {
  const root = findRoot(state, rootId);
  if (root.stop) {
    throw new RootBudgetRefused(root.stop.reason, rootTotals(state, rootId).availableCents);
  }
  requireAllowance(state, root);
  if (budgetStopId(state, root, now, root.position) !== undefined ||
      exceededReasons(state, root, now).length > 0) {
    throw new RootBudgetRefused('ceiling_stop', 0);
  }
}

/**
 * Read the initial budget history before the short access check starts. Apply later changes with
 * the same rules as the running budget writer.
 */
export function rootStartBudget(rows: StoredEvent[]) {
  const state = emptyBudget();
  /** Advance the local budget by one saved change so the next check can use its position. */
  function apply(row: StoredEvent) {
    applyBudget(state, row.event, row.sequence);
  }
  for (const row of rows) apply(row);
  /** Check the updated totals at the time of the proposed start, including any period reset. */
  function requireStart(rootId: string, now: Date) {
    requireRootStartCapacity(state, rootId, now);
  }
  return { apply, requireStart };
}
/** Save the first reason a run stopped and report that same reason on repeated attempts. */
async function stopRoot(state: BudgetState,
  payload: z.infer<typeof budgetRootStoppedDataSchema>, append: AppendBudgetChange) {
  const root = findRoot(state, payload.rootId);
  if (!root.stop) await append('budget.root_stopped', payload);
  const availableCents = rootTotals(state, root.rootId).availableCents;
  throw new RootBudgetRefused(root.stop!.reason, availableCents);
}
/** Attach a spending stop to the whole run when the call belongs to one. */
export async function stopRootAtCeiling(state: BudgetState, root: Root | undefined,
  stopId: string, append: AppendBudgetChange) {
  if (!root) return;
  const stop = { rootId: root.rootId, reason: 'ceiling_stop' as const, stopId };
  await stopRoot(state, stop, append);
}
/** Look up the saved run for a turn so callers do not need to trust a supplied identifier. */
export function turnRootId(state: BudgetState, conversationId: string, turnId: string) {
  /** Check both the conversation and turn so separate chats cannot share a run by accident. */
  function matchesTurn(root: Root) {
    return root.conversationId === conversationId && root.turnId === turnId;
  }
  return state.roots.find(matchesTurn)?.rootId;
}
/** Include a run identifier in a command only when the turn has a saved allowance. */
export function turnRootBinding(state: BudgetState, conversationId: string,
  turnId: string): { rootId?: string } {
  const rootId = turnRootId(state, conversationId, turnId);
  if (rootId === undefined) {
    return {};
  }
  return { rootId };
}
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

export type CallRetry = { retryDigest: string; bodyDigest: string; accessExpiresAt?: number };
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
