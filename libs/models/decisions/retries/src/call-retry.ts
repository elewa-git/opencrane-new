/** @file Reuse the recorded call and its original expiry without spending the same allowance twice. */

import type { ServerResponse } from 'node:http';

import { TurnOriginRefused } from '@opencrane/authz-turns/origin';
import type { BudgetState, ModelCall } from '@opencrane/budgets-replay/types';
import { knownAccessDeadline } from '@opencrane/budgets-writer';
import { history } from '@opencrane/event-store/event-history';
import { sha256Hex, sha256HexOfJson } from '@opencrane/events-digest';
import { BudgetRootStopReason } from '@opencrane/events-budgets/roots';
import { DecisionEventType, DecisionOutcome } from '@opencrane/events-decisions';
import { data } from '@opencrane/events-envelope/fields';

import type { BudgetActor } from '@opencrane/budgets-actor';
import { CallRetryRefused } from '@opencrane/budgets-root';
import { RootBudgetRefused, turnRootId } from '@opencrane/budgets-root/allowance';
import { BudgetRefused, requireBudget } from '@opencrane/budgets-root/refusal';

type NativeCall = {
  callId: string;
  accessExpiresAt: number;
  rootId: string;
  rootTurn: Pick<ModelCall, 'turnId' | 'threadId'>;
};

/**
 * Bind the access decision and dispatch to the same call. Recover the original decision when
 * retrying a call within a run.
 */
export async function grantModelCall(actor: BudgetActor,
  call: ModelCall & { requestId: string },
  raw: string, fresh: () => Promise<void>, admittedAt: number | undefined,
  allow: (reservationId: string, requestId: string) => Promise<string>, native?: NativeCall)
{
  // Use the verified turn binding; caller headers cannot choose a root.
  const rootId = native?.rootId ?? turnRootId(actor.state, call.conversationId, call.turnId);
  const bodyDigest = sha256Hex(raw);
  if (rootId === undefined) {
    const reservationId = await actor.beginCall(call, fresh, admittedAt);
    let decisionId: string;
    try {
      decisionId = await allow(reservationId, call.requestId);
    } catch (error) {
      await actor.releaseUndispatched(reservationId);
      throw error;
    }
    const dispatch = { callId: call.requestId, decisionId, bodyDigest,
      reservationId, modelCall: call };
    await actor.admitDispatch(dispatch, fresh, admittedAt);
    return { reservationId, requestId: call.requestId };
  }
  try {
    let identity = [actor.silo, rootId, call.computerId, call.generation,
      call.conversationId, call.turnId, call.threadId, bodyDigest];
    if (native) {
      // Keep changed bytes or bindings on the same call so the actor refuses replacement permits.
      identity = [actor.silo, 'native', native.callId];
    }
    const retryDigest = sha256HexOfJson(identity);
    const expiry = native ? { accessExpiresAt: native.accessExpiresAt } : {};
    const retry = { retryDigest, bodyDigest, ...expiry };
    const nativeAccess = native ? nativeRetryAccess(actor, retryDigest, native, fresh) : undefined;
    const confirmAccess = nativeAccess?.confirmAccess ?? fresh;
    const reservationId = await actor.beginCall(call, confirmAccess, admittedAt,
      rootId, retry, native?.rootTurn);
    /** Recover the reservation that was actually admitted, including an earlier retry. */
    function matchesReservation(saved: Reservation)
    {
      return saved.id === reservationId;
    }
    const saved = actor.state.reservations.find(matchesReservation)!;
    const requestId = saved.call.requestId!;
    const decisionId = await recoverDecision(actor, saved, allow,
      nativeAccess?.requireOriginalExpiry);
    const dispatch = { callId: requestId, decisionId, bodyDigest,
      reservationId, modelCall: saved.call, rootId };
    await actor.admitDispatch(dispatch, confirmAccess, admittedAt, native?.rootTurn);
    return { reservationId, requestId };
  } catch (error) {
    refuseRootCall(actor, call, error instanceof Error ? error : undefined);
  }
}

/** Pass on known budget and turn refusals while keeping failures to verify a retry private. */
function refuseRootCall(actor: BudgetActor, call: ModelCall, error: Error | undefined): never
{
  if (error instanceof TurnOriginRefused || error instanceof BudgetRefused)
    throw error;
  if (error instanceof RootBudgetRefused) {
    if (error.reason === BudgetRootStopReason.AllowanceExhausted && error.availableCents === 0) {
      throw new BudgetRefused('This run has reached its spending limit.');
    }
    if (error.reason === BudgetRootStopReason.CeilingStop) {
      requireBudget(actor.state, call, actor.now());
    }
  }
  // Keep access failures and uncertain permits private. Never issue a replacement decision.
  throw new CallRetryRefused();
}

/**
 * Keep a repeated call within the original access window even when fresh access checks take time.
 */
function nativeRetryAccess(actor: BudgetActor, retryDigest: string, native: NativeCall,
  fresh: () => Promise<void>)
{
  /** Locate the first attempt, even when another caller saved it while this request queued. */
  function matchesRetry(saved: Reservation)
  {
    return saved.retryDigest === retryDigest;
  }
  /** Use the expiry saved by the first attempt so another attempt cannot extend the window. */
  function requireOriginalExpiry()
  {
    // Read the permit again after queue waits; another attempt may have saved it first.
    const saved = actor.state.reservations.find(matchesRetry);
    const expiresAt = saved ? saved.accessExpiresAt : native.accessExpiresAt;
    if (expiresAt === undefined || Date.now() >= expiresAt) {
      throw new CallRetryRefused();
    }
  }
  /** Do not let a slow refresh carry the request beyond its original expiry. */
  async function confirmAccess()
  {
    requireOriginalExpiry();
    await fresh();
    requireOriginalExpiry();
  }
  const deadline = knownAccessDeadline(fresh);
  const original = { deadline };
  Object.assign(confirmAccess, original);
  return { confirmAccess, requireOriginalExpiry };
}

type Reservation = BudgetState['reservations'][number];
/** Reuse a decision only when the saved permit belongs to this exact reservation and context. */
async function savedDecision(actor: BudgetActor, saved: Reservation)
{
  const requestId = saved.call.requestId!;
  const rows = await history(actor.store, `decision-${requestId}`, actor.silo);
  if (rows.length === 0) {
    return undefined;
  }
  const event = rows[0]!.event;
  const decision = data(event);
  if (rows.length !== 1 || event.type !== DecisionEventType.Recorded ||
      decision['outcome'] !== DecisionOutcome.Allow || decision['requestId'] !== requestId ||
      decision['permitId'] !== saved.id || decision['contextDigest'] !== saved.call.contextDigest) {
    throw new CallRetryRefused();
  }
  return event.id;
}

/** Recheck the recorded decision after a failed save before declaring the result uncertain. */
async function recoverDecision(actor: BudgetActor, saved: Reservation,
  allow: (reservationId: string, requestId: string) => Promise<string>,
  requireOriginalExpiry?: () => void)
{
  const decisionId = await savedDecision(actor, saved);
  if (decisionId !== undefined) {
    return decisionId;
  }
  // Refuse a missing decision if reading its history used the remaining access time.
  requireOriginalExpiry?.();
  try {
    return await allow(saved.id, saved.call.requestId!);
  } catch {
    // Recover a lost append reply or the decision saved by a concurrent retry.
    const recovered = await savedDecision(actor, saved);
    if (recovered === undefined) {
      throw new CallRetryRefused();
    }
    return recovered;
  }
}

const retryRefusal = '{"error":"Model call retry refused"}';

/** Report only a known retry refusal and keep private decision and credential details out of it. */
export function refuseCallRetry(
  error: Error | undefined, response: ServerResponse, auditAttempted: boolean,
)
{
  if (!(error instanceof CallRetryRefused))
    return false;
  response.writeHead(auditAttempted ? 503 : 403);
  response.end(retryRefusal);
  return true;
}
