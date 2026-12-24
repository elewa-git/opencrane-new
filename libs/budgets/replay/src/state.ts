/** @file Apply budget events in order so recovery and the active writer calculate the same limits. */

import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { readEventFields, type EventEnvelope } from '@opencrane/events/envelope';
import {
  budgetExhaustedDataSchema,
  budgetStopReasonSchema,
} from '@opencrane/events-budgets/limits';
import { budgetCallDispatchAdmittedDataSchema } from '@opencrane/events/budget-reservations';
import {
  budgetRootAllowanceSetDataSchema,
  budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';
import type { modelUsageSchema } from '@opencrane/events-models-usage';
import {
  type callSchema, readCharge, readOutcome, readReservation, reservationSchema,
} from './reservation.ts';
import { costUnits, roundedCents, unitsPerCent } from '@opencrane/models-pricing';

/** Preserve the counts reported for each kind of token on a saved receipt. */
export type ReportedUsage = z.infer<typeof modelUsageSchema>;

/** Rebuild an exact price from the original tariff. Older and manual receipts give whole cents. */
export function receiptUnits(call: ModelCall, cents: number, usage?: ReportedUsage) {
  if (!usage) return BigInt(cents) * unitsPerCent;
  if (usage.priceTableId !== call.priceTableId) throw new Error('Settlement tariff changed');
  const units = costUnits(call.model, usage.inputTokens, usage.outputTokens,
    usage.cachedInputTokens, usage.cacheWriteTokens, call.priceTableId);
  if (roundedCents(units) !== cents) throw new Error('Settlement amount does not match usage');
  return units;
}
/** Preserve fractions until all calls in the period have been added together. */
export function settledUnits(call: BudgetState['reservations'][number]) {
  return receiptUnits(call.call, call.settledCents ?? 0, call.usage);
}
/** Count complete cents towards an integer limit so display rounding cannot stop a call early. */
export function wholeCents(units: bigint) {
  return safeTotal(units / unitsPerCent);
}

/** Reject a model request when the original hold can no longer cover it. */
export class ModelRequestRefused extends Error {}
/** Identify the turn, payer and tariff used to place a hold. */
export type ModelCall = z.infer<typeof callSchema>;
const ceilingsSchema = z.array(z.object({ scope: z.enum(['paying_group', 'assistant']), scopeId: z.string(), ceilingCents: z.int().nonnegative() }));
const stopSchema = z.object({ id: z.string(), position: z.int().nonnegative(),
  reasons: z.array(budgetStopReasonSchema) });
const stoppedWorkSchema = z.object({ conversationId: z.string(), turnId: z.string(),
  stopId: z.string() });
const rootSchema = budgetRootAllowanceSetDataSchema.extend({
  position: z.int().nonnegative(), stop: budgetRootStoppedDataSchema.optional(),
});
/** Check the saved spending position and all unsettled holds before replay continues. */
export const stateSchema = z.object({ dailyCeilingCents: z.int().nonnegative(), ceilingCents: z.int().nonnegative(),
  periodStart: z.string().optional(), defaultPayingGroupId: z.string().optional(), ceilings: ceilingsSchema.default([]), sequence: z.int().nonnegative().default(0),
  roots: z.array(rootSchema).default([]), reservations: z.array(reservationSchema), limits: z.array(budgetStopReasonSchema).default([]),
  dispatches: z.array(budgetCallDispatchAdmittedDataSchema).default([]),
  stops: z.array(stopSchema).default([]), stoppedWork: z.array(stoppedWorkSchema).default([]) });
/** Keep the running limits, holds and stops for a single silo. */
export type BudgetState = z.infer<typeof stateSchema>;
/** Identify usage paid for by a personal plan outside the organisation budget. */
export const chatGptPlan = 'chatgpt-plan';

/** Require a matching paid call unless this send belongs to a known unmetered service. */
export function requireDispatchReservation(state: BudgetState,
  input: z.infer<typeof budgetCallDispatchAdmittedDataSchema>) {
  if (input.reservationId === undefined) {
    // Keep non-metered sends in the same queue so saved spending stops still refuse them.
    const unmetered = ['provider-reachability', 'computer-egress', 'mcp-zero-cost', chatGptPlan];
    if (!unmetered.includes(input.modelCall.model)) {
      throw new Error('Paid calls need a reservation');
    }
    return;
  }
  /** Match the recorded reservation before changing the money held for this call. */
  function matchesReservation(saved: BudgetState['reservations'][number]) {
    return saved.id === input.reservationId;
  }
  const reservation = state.reservations.find(matchesReservation);
  if (!reservation || reservation.settledCents !== undefined || reservation.expired) {
    throw new Error('Reservation is no longer open');
  }
  if ((reservation.bodyDigest !== undefined && reservation.bodyDigest !== input.bodyDigest) ||
      reservation.rootId !== input.rootId ||
      !isDeepStrictEqual(reservation.call, input.modelCall) ||
      (reservation.call.requestId !== undefined && reservation.call.requestId !== input.callId)) {
    throw new Error('Reservation binding changed');
  }
}
/** Start replay with no spending authority until a saved limit grants it. */
export const emptyBudget = (): BudgetState => ({ dailyCeilingCents: 0, ceilingCents: 0, ceilings: [], sequence: 0, roots: [], reservations: [], dispatches: [], limits: [], stops: [], stoppedWork: [] });
const outcomes = reservationSchema.shape.outcome.unwrap().enum;
const reservationKey = z.object({ reservationId: reservationSchema.shape.id.optional() });
const period = z.object({ periodStart: stateSchema.shape.periodStart.unwrap() });

/** Match a receipt or expiry to its original hold before checking any amount. */
function requiredReservation(state: BudgetState, id: string | undefined)
{
  /** Compare the saved id without converting malformed references to strings. */
  function matches(reservation: BudgetState['reservations'][number])
  {
    return reservation.id === id;
  }
  const reservation = state.reservations.find(matches);
  if (!reservation)
    throw new Error('Unknown reservation');
  return reservation;
}

/** Apply the same spending rules in order during recovery and live processing. */
export function applyBudget(state: BudgetState, event: EventEnvelope, sequence = state.sequence): void
{
  if (!event.type.startsWith('budget.'))
    return;
  state.sequence = sequence;
  // Check the outer record at the original position, even for older budget event types.
  const reservationId = readEventFields(event, reservationKey).data?.reservationId;
  applyRoot(state, event, sequence);
  if (event.type === 'budget.ceiling_set')
  {
    const settings = applyStopConfiguration(state, event);
    applyCeiling(state, event, settings);
  }
  else if (event.type === 'budget.exhausted')
    applyExhaustion(state, event);
  else if (event.type === 'budget.period_started')
  {
    const value = readEventFields(event, period);
    if (!value.success)
      throw value.error;
    state.periodStart = value.data.periodStart;
  }
  else if (event.type === 'budget.reserved')
    state.reservations.push(readReservation(event));
  else if (event.type === 'budget.reservation_expired')
  {
    // A late usage report can still settle this call after its send permission expires.
    const reservation = requiredReservation(state, reservationId);
    reservation.expired = true;
  }
  else if (event.type === 'budget.call_dispatch_admitted')
    state.dispatches.push(budgetCallDispatchAdmittedDataSchema.parse(event.data));
  else if (event.type === 'budget.settled')
    applySettlement(requiredReservation(state, reservationId), event);
}
/**
 * Keep the larger exact charge when reports disagree, and update the outcome even when the amount
 * stays the same.
 */
function applySettlement(reservation: BudgetState['reservations'][number], event: EventEnvelope)
{
  const { settledCents, usage } = readCharge(event);
  if (receiptUnits(reservation.call, settledCents, usage) >= settledUnits(reservation))
  {
    reservation.settledCents = settledCents;
    reservation.usage = usage;
  }
  reservation.outcome = readOutcome(event);
  reservation.outcomeUnknown = reservation.outcome === outcomes.unknown;
}
/** Restore the original spending allowance and the first recorded stop for this work. */
function applyRoot(state: BudgetState, event: EventEnvelope, sequence: number) {
  if (event.type === 'budget.root_allowance_set') {
    const allowance = budgetRootAllowanceSetDataSchema.parse(event.data);
    if (allowance.maintenance && allowance.allowanceCents !== 100) {
      throw new Error('Invalid maintenance allowance');
    }
    const root = { ...allowance, position: sequence };
    state.roots.push(root);
  } else if (event.type === 'budget.root_stopped') {
    const stop = budgetRootStoppedDataSchema.parse(event.data);
    /** Apply a stop only to the allowance named by the event. */
    function matches(root: BudgetState['roots'][number]) {
      return root.rootId === stop.rootId;
    }
    const root = state.roots.find(matches);
    if (!root) throw new Error('Unknown root');
    root.stop ??= stop;
  }
}
const monthlySetting = z.object({
  scope: z.string(),
  scopeId: ceilingsSchema.element.shape.scopeId.optional(),
  ceilingCents: stateSchema.shape.ceilingCents.optional(),
});
const dailySetting = z.object({ dailyCeilingCents: stateSchema.shape.dailyCeilingCents.optional() });
const defaultPayer = stateSchema.pick({ defaultPayingGroupId: true });

/** Keep separate spending limits for the silo, each paying group and each assistant. */
function applyCeiling(state: BudgetState, event: EventEnvelope,
  settings: ReturnType<typeof applyStopConfiguration>)
{
  const ceilingCents = stateSchema.shape.ceilingCents.parse(settings.ceilingCents);
  if (settings.scope === 'global')
  {
    state.ceilingCents = ceilingCents;
    if (settings.dailyCeilingCents !== undefined)
      state.dailyCeilingCents = settings.dailyCeilingCents;
    const payer = readEventFields(event, defaultPayer);
    if (!payer.success)
      throw payer.error;
    if (payer.data.defaultPayingGroupId !== undefined)
      state.defaultPayingGroupId = payer.data.defaultPayingGroupId;
    return;
  }
  const scope = ceilingsSchema.element.shape.scope.parse(settings.scope);
  const scopeId = ceilingsSchema.element.shape.scopeId.parse(settings.scopeId);
  /** Retain limits that belong to a different assistant or group. */
  function otherScope(limit: BudgetState['ceilings'][number])
  {
    return limit.scope !== scope || limit.scopeId !== scopeId;
  }
  state.ceilings = state.ceilings.filter(otherScope);
  state.ceilings.push({ scope, scopeId, ceilingCents });
}
/**
 * Sum reported charges by the original call’s UTC day and month, including receipts that arrived
 * after a reset.
 */
function periodUsage(state: BudgetState, now: Date, scope?: { scope: 'paying_group' | 'assistant'; scopeId: string }) {
  const day = now.toISOString().slice(0, 10), month = day.slice(0, 7);
  let today = 0n, monthly = 0n;
  for (const r of state.reservations) {
    if (scope && (scope.scope === 'paying_group' ? r.call.payingGroupId : r.call.assistantId) !== scope.scopeId) continue;
    if (r.settledCents === undefined) continue;
    const units = settledUnits(r);
    if (r.time.startsWith(day)) today += units;
    if (r.time.startsWith(month)) monthly += units;
  }
  return { today, monthly };
}
/**
 * Return spending for the installation or a selected payer or assistant using the same period
 * rules.
 */
export function totals(state: BudgetState, now = new Date(), scope?: Parameters<typeof periodUsage>[2]) {
  return periodTotals(state, periodUsage(state, now, scope), scope);
}
/**
 * Round each period once for display and show zero reserved funds because calls incur charges
 * only when usage is reported.
 */
function periodTotals(state: BudgetState, usage: ReturnType<typeof periodUsage>, scope?: Parameters<typeof periodUsage>[2]) {
  const todayCents = roundedCents(usage.today);
  const monthCents = roundedCents(usage.monthly);
  const reservedCents = 0;
  return { todayCents, monthCents, reservedCents, dailyCeilingCents: state.dailyCeilingCents,
    ceilingCents: scope ? state.ceilings.find(c => c.scope === scope.scope && c.scopeId === scope.scopeId)?.ceilingCents : state.ceilingCents };
}
/** Reject a total that would lose precision when converted to cents. */
function safeTotal(value: bigint) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Budget total overflow');
  return result;
}
/**
 * Show the limits and recorded stops alongside spending. Compare exact costs with each limit
 * before display rounding.
 */
export function budgetSummary(state: BudgetState, now = new Date()) {
  /**
   * Check a payer or assistant against its own monthly usage so unrelated calls cannot exhaust
   * its limit.
   */
  function ceilingSummary(ceiling: BudgetState['ceilings'][number]) {
    const usage = periodUsage(state, now, ceiling);
    return { ...ceiling, ...periodTotals(state, usage, ceiling),
      monthlyLimitReached: wholeCents(usage.monthly) >= ceiling.ceilingCents };
  }
  const ceilings = state.ceilings.map(ceilingSummary);
  const usage = periodUsage(state, now);
  return { ...periodTotals(state, usage), stops: state.stops, stoppedWork: state.stoppedWork,
    monthlyLimitReached: wholeCents(usage.monthly) >= state.ceilingCents,
    dailyLimitReached: wholeCents(usage.today) >= state.dailyCeilingCents,
    sequence: state.sequence, defaultPayingGroupId: state.defaultPayingGroupId ?? null,
    periodStart: state.periodStart ?? null, ceilings };
}
type StopReason = z.infer<typeof budgetStopReasonSchema>;
/** Apply a group or assistant limit only to work it covers. */
export function matchesScope(reason: StopReason, call: Pick<ModelCall, 'payingGroupId' | 'assistantId'>) {
  if (reason.scope === 'global') {
    return true;
  }
  if (reason.scope === 'paying_group') {
    return reason.scopeId === call.payingGroupId;
  }
  return reason.scopeId === call.assistantId;
}
/** Name the kind of limit without disclosing another payer’s spending. */
function capMessage(reason: StopReason): string {
  if (reason.scope === 'global') {
    return `Silo spending cap reached (${reason.kind})`;
  }
  if (reason.scope === 'paying_group') {
    return 'Paying group spending cap reached';
  }
  return 'Assistant spending cap reached';
}
/** Explain only the limits that affected this call. */
export function budgetStopMessage(state: BudgetState, call: ModelCall, stopId: string): string {
  /** Look up the original stop before using its reasons. */
  function matchesStop(stop: BudgetState['stops'][number]) {
    return stop.id === stopId;
  }
  const stop = state.stops.find(matchesStop);
  if (!stop) {
    throw new Error('Unknown budget stop');
  }
  const messages: string[] = [];
  // Keep the saved cause after recovery, but omit caps belonging to other work.
  for (const reason of stop.reasons) {
    if (matchesScope(reason, call)) {
      messages.push(capMessage(reason));
    }
  }
  return messages.join('; ') +
    '; ask an Owner or Admin or wait for the next UTC budget period';
}
/** Keep daily and monthly limits for the same payer separate. */
function sameLimit(left: StopReason, right: StopReason) {
  if (left.scope !== right.scope || left.kind !== right.kind) {
    return false;
  }
  if (left.scope === 'global' || right.scope === 'global') {
    return true;
  }
  return left.scopeId === right.scopeId;
}
/** Compute the start and next reset from the UTC day or month of the event. */
function periodDates(kind: StopReason['kind'], now: Date) {
  const reset = new Date(now);
  let periodStart: string;
  if (kind === 'daily') {
    periodStart = `${now.toISOString().slice(0, 10)}T00:00:00.000Z`;
    reset.setUTCDate(reset.getUTCDate() + 1);
  } else {
    periodStart = `${now.toISOString().slice(0, 7)}-01T00:00:00.000Z`;
    reset.setUTCDate(1);
    reset.setUTCMonth(reset.getUTCMonth() + 1);
  }
  reset.setUTCHours(0, 0, 0, 0);
  return { periodStart, resetAt: reset.toISOString() };
}
/** Record the period and whole cents that count towards a stop, excluding unreported calls. */
function reasonTotals(state: BudgetState, limit: StopReason, now: Date): StopReason {
  const scope = limit.scope === 'global' ? undefined : limit;
  const usage = periodUsage(state, now, scope);
  const units = limit.kind === 'daily' ? usage.today : usage.monthly;
  return { ...limit, ...periodDates(limit.kind, now), settledCents: wholeCents(units),
    reservedCents: 0, attemptedBoundCents: 0 };
}
/** Keep the original stop for a turn even when the event is seen again. */
function stopWork(state: BudgetState, work: Pick<ModelCall, 'conversationId' | 'turnId'>,
  stopId: string) {
  /** Identify the same turn within its conversation. */
  function matchesWork(saved: BudgetState['stoppedWork'][number]) {
    return saved.conversationId === work.conversationId && saved.turnId === work.turnId;
  }
  if (!state.stoppedWork.some(matchesWork)) {
    state.stoppedWork.push({ conversationId: work.conversationId, turnId: work.turnId, stopId });
  }
}
/**
 * Keep a refusal caused by usage on the affected request so other replies can finish. Apply
 * administrative stops to matching work.
 */
function recordStop(state: BudgetState, event: EventEnvelope, reasons: StopReason[]) {
  state.stops.push({ id: event.id, position: state.sequence, reasons });
  // A metered refusal belongs to the next paid request. Other replies can still finish.
  if (reasons.every(reason => reason.reason === 'limit_reached')) return;
  for (const reservation of state.reservations) {
    for (const reason of reasons) {
      if (estimatedStop(reason) && reservation.amountCents === 0) continue;
      if (matchesScope(reason, reservation.call)) {
        stopWork(state, reservation.call, event.id);
        break;
      }
    }
  }
}
/**
 * Reconstruct older stops that included outstanding holds so saved refusals can still refer to
 * their original settings.
 */
function legacyCeilingStop(state: BudgetState, reason: StopReason) {
  let held = 0n;
  for (const r of state.reservations) {
    if (r.amountCents && (r.settledCents === undefined || r.outcomeUnknown) &&
        matchesScope(reason, r.call)) held += BigInt(r.amountCents);
  }
  if (held + BigInt(reason.settledCents) < BigInt(reason.ceilingCents)) return;
  return { ...reason, reason: 'ceiling_lowered' as const, reservedCents: safeTotal(held) };
}
/** Identify older refusals based on expected cost so replay cannot apply them to new calls. */
function estimatedStop(reason: StopReason) {
  return reason.reason === 'bound_refused' || (reason.reason === 'ceiling_lowered' &&
    reason.reservedCents > 0 && reason.settledCents < reason.ceilingCents);
}
/**
 * Check whether a new or reduced limit stops existing work using spending at the time of the
 * change.
 */
function configurationStop(state: BudgetState, limit: StopReason, prior: StopReason | undefined,
  now: Date): StopReason | undefined {
  // A first scoped ceiling lowers the previous unlimited allowance.
  if (prior && limit.ceilingCents >= prior.ceilingCents) return;
  const reason = reasonTotals(state, limit, now);
  if (reason.settledCents < limit.ceilingCents) return legacyCeilingStop(state, reason);
  reason.reason = limit.ceilingCents === 0 ? 'zero_ceiling' : 'ceiling_lowered';
  return reason;
}
/**
 * Update limits from a settings change. Preserve unchanged limits’ identifiers so editing one
 * limit cannot clear another stop.
 */
function applyStopConfiguration(state: BudgetState, event: EventEnvelope)
{
  const monthly = readEventFields(event, monthlySetting);
  if (!monthly.success)
    throw monthly.error;
  const payload = monthly.data;
  const now = new Date(event.time);
  const reasons: StopReason[] = [];
  const kinds = payload.scope === 'global' ? ['monthly', 'daily'] as const : ['monthly'] as const;
  let dailyCeilingCents: number | undefined;
  for (const kind of kinds)
  {
    let value = payload.ceilingCents;
    if (kind === 'daily')
    {
      const daily = readEventFields(event, dailySetting);
      if (!daily.success)
        throw daily.error;
      dailyCeilingCents = daily.data.dailyCeilingCents;
      value = dailyCeilingCents;
    }
    if (value === undefined) {
      /** Keep an existing daily limit when an older setting omits it. */
      function isDaily(limit: StopReason) {
        return limit.scope === 'global' && limit.kind === 'daily';
      }
      if (state.limits.some(isDaily)) {
        continue;
      }
      // Keep the original zero daily limit when older initial settings omit it.
      value = state.dailyCeilingCents;
    }
    const candidateData = { scope: payload.scope,
      ...(payload.scopeId === undefined ? {} : { scopeId: payload.scopeId }),
      kind, reason: 'limit_reached', ...periodDates(kind, now), ceilingCents: value,
      settledCents: 0, reservedCents: 0, attemptedBoundCents: 0, configurationId: event.id };
    const candidate = budgetStopReasonSchema.parse(candidateData);
    /** Find the last configuration of this limit before applying a change. */
    function isLimit(limit: StopReason) {
      return sameLimit(limit, candidate);
    }
    const prior = state.limits.find(isLimit);
    // Keep an unchanged ceiling's reference so another edit cannot act as Resume.
    if (prior?.ceilingCents === candidate.ceilingCents) {
      continue;
    }
    /** Preserve the limits for other periods and payers. */
    function otherLimit(limit: StopReason) {
      return !isLimit(limit);
    }
    state.limits = state.limits.filter(otherLimit);
    state.limits.push(candidate);
    const reason = configurationStop(state, candidate, prior, now);
    if (reason) reasons.push(reason);
  }
  if (reasons.length)
    recordStop(state, event, reasons);
  return { ...payload, dailyCeilingCents };
}
/** Replay earlier limits as well as explicit stop reasons and references. */
function applyExhaustion(state: BudgetState, event: EventEnvelope) {
  const payload = budgetExhaustedDataSchema.parse(event.data);
  if ('stopId' in payload) {
    const stopId = payload.stopId;
    /** Look up the original stop before using its reasons. */
    function matchesStop(stop: BudgetState['stops'][number]) {
      return stop.id === stopId;
    }
    if (!state.stops.some(matchesStop)) {
      throw new Error('Unknown budget stop');
    }
    stopWork(state, payload.work, stopId);
    return;
  }
  let reasons: StopReason[];
  if ('reasons' in payload) {
    reasons = payload.reasons;
  } else {
    reasons = [];
    for (const limit of state.limits) {
      if (limit.scope !== payload.scope) {
        continue;
      }
      if (limit.scope !== 'global' && 'scopeId' in payload && limit.scopeId !== payload.scopeId) {
        continue;
      }
      const reason = reasonTotals(state, limit, new Date(event.time));
      reason.reason = 'legacy_exhaustion';
      reasons.push(reason);
    }
  }
  recordStop(state, event, reasons);
  if ('work' in payload && payload.work) {
    stopWork(state, payload.work, event.id);
  }
}
type BudgetWork = Pick<ModelCall, 'conversationId' | 'turnId' | 'assistantId' | 'payingGroupId'>;
/** Keep a stopped turn closed even after its wider spending limit resets. */
export function budgetStopId(state: BudgetState, call: BudgetWork, now: Date,
  admittedAt?: number): string | undefined {
  for (const work of state.stoppedWork) {
    if (work.conversationId === call.conversationId && work.turnId === call.turnId) {
      return work.stopId;
    }
  }
  return scopeStopId(state, call, now, admittedAt);
}

type BudgetScope = Pick<ModelCall, 'assistantId' | 'payingGroupId'>;
/**
 * Decide whether a stop applies to this caller. A refusal on another turn must allow a reply
 * already in progress to finish.
 */
function blocksScope(reason: StopReason, call: BudgetScope, admittedAt?: number) {
  if (estimatedStop(reason) || !matchesScope(reason, call)) return false;
  // Paid sends recheck actual usage separately. A refusal on another turn
  // must not cancel a reply that was already in progress.
  return admittedAt === undefined || reason.reason !== 'limit_reached';
}
/**
 * Find a stop that still applies to the payer or assistant. Zero limits remain in force across
 * period resets.
 */
export function scopeStopId(state: BudgetState, call: BudgetScope, now: Date, admittedAt?: number) {
  // Keep zero ceilings binding after their first period resets.
  for (const limit of state.limits) {
    if (matchesScope(limit, call) && limit.ceilingCents === 0) {
      return limit.configurationId;
    }
  }
  for (const stop of state.stops) {
    for (const reason of stop.reasons) {
      if (!blocksScope(reason, call, admittedAt)) continue;
      // Keep a saved turn stopped even after its limit recovers, without a money hold.
      if (admittedAt !== undefined && stop.position > admittedAt) return stop.id;
      if (now.toISOString() >= reason.resetAt) {
        continue;
      }
      for (const limit of state.limits) {
        if (sameLimit(limit, reason) && limit.configurationId === reason.configurationId) {
          return stop.id;
        }
      }
    }
  }
  return undefined;
}
/**
 * List every applicable limit already reached by recorded usage so the refusal explains all
 * affected budgets.
 */
export function exceededReasons(state: BudgetState, call: BudgetScope, now: Date): StopReason[] {
  const reasons: StopReason[] = [];
  for (const limit of state.limits) {
    if (!matchesScope(limit, call)) {
      continue;
    }
    const reason = reasonTotals(state, limit, now);
    if (reason.settledCents >= reason.ceilingCents) {
      reasons.push(reason);
    }
  }
  return reasons;
}
/** Supply the measured token counts needed to verify a model charge. */
export type ModelUsage = {
  /** Include all prompt tokens in this count, including cached input. */
  inputTokens: number;
  /** Count tokens returned by the model. */
  outputTokens: number;
  /** Count input tokens read from the provider cache. */
  cachedInputTokens?: number | undefined;
  /** Count input tokens saved to the provider cache. */
  cacheWriteTokens?: number | undefined;
};
