import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { budgetExhaustedDataSchema, budgetStopReasonSchema,
  budgetCallDispatchAdmittedDataSchema, budgetRootAllowanceSetDataSchema,
  budgetRootStoppedDataSchema, modelUsageSchema,
  optionalProviderTurnBindingSchema, type EventEnvelope } from '@opencrane/events';

// Pinned standard USD prices, 2 October 2026, at the existing EUR 95/100 planning FX.
// Integer euro cents per billion tokens retain the $0.125 cache-write rate exactly.
export const priceTableId = 'openai-2026-10-02-all-eur95';
export const shortContextTokens = 272_000;
const perTokens = 1_000_000_000;
function rates(input: number, cached: number | null, writes: number | null, output: number) {
  return { inputCents: input * 95, cachedInputCents: cached === null ? null : cached * 95,
    cacheWriteCents: writes === null ? null : writes * 95, outputCents: output * 95 };
}
// USD thousandths per million tokens; this is the only price data to update.
export const models = [
  { id: 'gpt-6-astra', short: rates(10000, 1000, 12500, 50000), long: rates(20000, 2000, 25000, 75000) },
  { id: 'gpt-6.1-sol', short: rates(2000, 100, 2500, 10000), long: rates(4000, 200, 5000, 15000) },
  { id: 'gpt-6-luna', short: rates(100, 10, 125, 500), long: rates(200, 20, 250, 750) },
  { id: 'gpt-6-sol', short: rates(2000, 200, 2500, 10000), long: rates(4000, 400, 5000, 15000) },
  { id: 'gpt-5.6-sol', short: rates(4000, 400, 5000, 20000), long: rates(8000, 800, 10000, 30000) },
  { id: 'gpt-5.6-terra', short: rates(2000, 200, 2500, 12000), long: rates(4000, 400, 5000, 18000) },
  { id: 'gpt-5.6-luna', short: rates(200, 20, 250, 1200), long: rates(400, 40, 500, 1800) },
  { id: 'gpt-5.5', short: rates(5000, 500, null, 30000), long: rates(10000, 1000, null, 45000) },
  { id: 'gpt-5.5-pro', short: rates(30000, null, null, 180000), long: rates(60000, null, null, 270000) },
  { id: 'gpt-5.4', short: rates(2500, 250, null, 15000), long: rates(5000, 500, null, 22500) },
  { id: 'gpt-5.4-pro', short: rates(30000, null, null, 180000), long: rates(60000, null, null, 270000) },
].map(row => ({ ...row, default: row.id === 'gpt-6.1-sol', retired: false, priceTableId, perTokens })).concat([
  // Keep the original tariff for reservations made before the registry upgrade.
  { id: 'gpt-5-nano', short: rates(50, null, null, 400), long: rates(50, null, null, 400) },
  { id: 'gpt-5-mini', short: rates(250, null, null, 2000), long: rates(250, null, null, 2000) },
].map(row => ({ ...row, default: false, retired: true, priceTableId: 'openai-2026-10-02-eur95', perTokens })));
/**
 * Keep retired tariffs available for older receipts while excluding their models from new
 * choices.
 */
export function isActiveModel(modelId: string) {
  return models.some(model => model.id === modelId && !model.retired);
}
function priceFor(model: string, inputTokens: number, tariffId?: string) {
  const modelPrice = models.find(row => row.id === model);
  if (!modelPrice) throw new Error('Unknown model');
  if (tariffId !== undefined && tariffId !== modelPrice.priceTableId) throw new Error('Unknown model tariff');
  return inputTokens <= shortContextTokens ? modelPrice.short : modelPrice.long;
}
/**
 * Round a non-negative charge up for display and reject totals that JavaScript cannot represent
 * safely.
 */
export function roundedCents(numerator: bigint): number {
  const cents = Number((numerator + BigInt(perTokens) - 1n) / BigInt(perTokens));
  if (!Number.isSafeInteger(cents)) throw new Error('Cost overflow');
  return cents;
}
/**
 * Price each token category once using integer arithmetic so fractions of a cent survive
 * aggregation.
 */
function costUnits(model: string, inputTokens: number, outputTokens: number, cachedInputTokens = 0, cacheWriteTokens = 0, tariffId?: string): bigint {
  if (![inputTokens, outputTokens, cachedInputTokens, cacheWriteTokens].every(n => Number.isSafeInteger(n) && n >= 0) ||
      cachedInputTokens + cacheWriteTokens > inputTokens) throw new Error('Invalid usage');
  const price = priceFor(model, inputTokens, tariffId);
  if ((cachedInputTokens && price.cachedInputCents === null) || (cacheWriteTokens && price.cacheWriteCents === null)) throw new Error('Unsupported cache usage');
  return BigInt(inputTokens - cachedInputTokens - cacheWriteTokens) * BigInt(price.inputCents) +
    BigInt(cachedInputTokens) * BigInt(price.cachedInputCents ?? 0) + BigInt(cacheWriteTokens) * BigInt(price.cacheWriteCents ?? 0) +
    BigInt(outputTokens) * BigInt(price.outputCents);
}
/** Express the price of a usage report in the whole cents required by its receipt. */
export function costCents(...usage: Parameters<typeof costUnits>): number {
  return roundedCents(costUnits(...usage));
}

const unitsPerCent = BigInt(perTokens);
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

export class ModelRequestRefused extends Error {}
export function data(event: Pick<EventEnvelope, 'data'>): Record<string, unknown> {
  return z.record(z.string(), z.unknown()).parse(event.data);
}
const callSchema = optionalProviderTurnBindingSchema.safeExtend({
  requestId: z.string().optional(), model: z.string(), priceTableId: z.string().min(1),
  computerId: z.string(), assistantId: z.string(), requesterId: z.string(),
  generation: z.int().nonnegative().optional(),
  conversationId: z.string(), turnId: z.string(), threadId: z.string(),
  payingGroupId: z.string().optional(), contextDigest: z.string(),
});
export function checkedManagedReservation(event: EventEnvelope) {
  const input = data(event);
  const call = callSchema.parse(input['modelCall']);
  return input['dispatchGate'] === 1 && call.providerId !== undefined &&
    call.bindingSequence !== undefined && call.requestId !== undefined &&
    call.generation !== undefined;
}
export type ModelCall = z.infer<typeof callSchema>;
const reservationSchema = z.object({ id: z.string(), amountCents: z.int().nonnegative(), time: z.string(),
  rootId: z.string().optional(), call: callSchema, dispatchGate: z.literal(1).optional(),
  retryDigest: z.string().optional(), bodyDigest: z.string().optional(),
  accessExpiresAt: z.int().nonnegative().optional(),
  expired: z.literal(true).optional(), outcome: z.enum(['unknown', 'not_dispatched']).optional(),
  usage: modelUsageSchema.optional(),
  settledCents: z.int().nonnegative().optional(), outcomeUnknown: z.boolean().optional() });
const ceilingsSchema = z.array(z.object({ scope: z.enum(['paying_group', 'assistant']), scopeId: z.string(), ceilingCents: z.int().nonnegative() }));
const stopSchema = z.object({ id: z.string(), position: z.int().nonnegative(),
  reasons: z.array(budgetStopReasonSchema) });
const stoppedWorkSchema = z.object({ conversationId: z.string(), turnId: z.string(),
  stopId: z.string() });
const rootSchema = budgetRootAllowanceSetDataSchema.extend({
  position: z.int().nonnegative(), stop: budgetRootStoppedDataSchema.optional(),
});
export const stateSchema = z.object({ dailyCeilingCents: z.int().nonnegative(), ceilingCents: z.int().nonnegative(),
  periodStart: z.string().optional(), defaultPayingGroupId: z.string().optional(), ceilings: ceilingsSchema.default([]), sequence: z.int().nonnegative().default(0),
  roots: z.array(rootSchema).default([]), reservations: z.array(reservationSchema), limits: z.array(budgetStopReasonSchema).default([]),
  dispatches: z.array(budgetCallDispatchAdmittedDataSchema).default([]),
  stops: z.array(stopSchema).default([]), stoppedWork: z.array(stoppedWorkSchema).default([]) });
export type BudgetState = z.infer<typeof stateSchema>;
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
export const emptyBudget = (): BudgetState => ({ dailyCeilingCents: 0, ceilingCents: 0, ceilings: [], sequence: 0, roots: [], reservations: [], dispatches: [], limits: [], stops: [], stoppedWork: [] });
/**
 * Apply one saved budget change in order. Use the same rules during recovery and live processing.
 */
export function applyBudget(state: BudgetState, event: EventEnvelope, sequence = state.sequence): void {
  if (!event.type.startsWith('budget.')) return;
  state.sequence = sequence;
  const d = data(event);
  applyRoot(state, event, sequence);
  if (event.type === 'budget.ceiling_set') {
    applyStopConfiguration(state, event);
    applyCeiling(state, d);
  } else if (event.type === 'budget.exhausted') applyExhaustion(state, event);
  else if (event.type === 'budget.period_started') state.periodStart = z.string().parse(d['periodStart']);
  else if (event.type === 'budget.reserved') {
    // Older calls did not repeat the group in modelCall; the envelope already bound it.
    state.reservations.push({ id: z.string().parse(d['reservationId']), time: event.time,
      amountCents: z.int().nonnegative().parse(d['amountCents']),
      dispatchGate: z.literal(1).optional().parse(d['dispatchGate']),
      rootId: z.string().optional().parse(d['rootId']),
      retryDigest: z.string().optional().parse(d['retryDigest']),
      bodyDigest: z.string().optional().parse(d['bodyDigest']),
      accessExpiresAt: z.int().nonnegative().optional().parse(d['accessExpiresAt']),
      call: callSchema.parse({ ...data({ ...event, data: d['modelCall'] }), payingGroupId: d['payingGroupId'] }) });
  } else if (event.type === 'budget.reservation_expired') {
    function matchesReservation(reservation: BudgetState['reservations'][number]) {
      return reservation.id === d['reservationId'];
    }
    const reservation = state.reservations.find(matchesReservation);
    if (!reservation) {
      throw new Error('Unknown reservation');
    }
    // A late usage report can still settle this call after its send permission expires.
    reservation.expired = true;
  } else if (event.type === 'budget.call_dispatch_admitted') {
    state.dispatches.push(budgetCallDispatchAdmittedDataSchema.parse(event.data));
  } else if (event.type === 'budget.settled') {
    applySettlement(state, d);
  }
}
/**
 * Keep the larger exact charge when reports disagree, and update the outcome even when the amount
 * stays the same.
 */
function applySettlement(state: BudgetState, d: ReturnType<typeof data>) {
  const reservation = state.reservations.find(r => r.id === d['reservationId']);
  if (!reservation) throw new Error('Unknown reservation');
  const cents = z.int().nonnegative().parse(d['settledCents']);
  const usage = reservationSchema.shape.usage.parse(d['usage']);
  if (receiptUnits(reservation.call, cents, usage) >= settledUnits(reservation)) {
    reservation.settledCents = cents;
    reservation.usage = usage;
  }
  reservation.outcome = reservationSchema.shape.outcome.parse(d['outcome']);
  reservation.outcomeUnknown = d['outcome'] === 'unknown';
}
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
    function matches(root: BudgetState['roots'][number]) {
      return root.rootId === stop.rootId;
    }
    const root = state.roots.find(matches);
    if (!root) throw new Error('Unknown root');
    root.stop ??= stop;
  }
}
function applyCeiling(state: BudgetState, d: Record<string, unknown>) {
  const ceilingCents = z.int().nonnegative().parse(d['ceilingCents']);
  if (d['scope'] === 'global') {
    state.ceilingCents = ceilingCents;
    if (d['dailyCeilingCents'] !== undefined) state.dailyCeilingCents = z.int().nonnegative().parse(d['dailyCeilingCents']);
    if (d['defaultPayingGroupId'] !== undefined) state.defaultPayingGroupId = z.string().parse(d['defaultPayingGroupId']);
    return;
  }
  const scope = z.enum(['paying_group', 'assistant']).parse(d['scope']), scopeId = z.string().parse(d['scopeId']);
  state.ceilings = state.ceilings.filter(c => c.scope !== scope || c.scopeId !== scopeId);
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
export function matchesScope(reason: StopReason, call: Pick<ModelCall, 'payingGroupId' | 'assistantId'>) {
  if (reason.scope === 'global') {
    return true;
  }
  if (reason.scope === 'paying_group') {
    return reason.scopeId === call.payingGroupId;
  }
  return reason.scopeId === call.assistantId;
}
function capMessage(reason: StopReason): string {
  if (reason.scope === 'global') {
    return `Silo spending cap reached (${reason.kind})`;
  }
  if (reason.scope === 'paying_group') {
    return 'Paying group spending cap reached';
  }
  return 'Assistant spending cap reached';
}
export function budgetStopMessage(state: BudgetState, call: ModelCall, stopId: string): string {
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
function sameLimit(left: StopReason, right: StopReason) {
  if (left.scope !== right.scope || left.kind !== right.kind) {
    return false;
  }
  if (left.scope === 'global' || right.scope === 'global') {
    return true;
  }
  return left.scopeId === right.scopeId;
}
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
function stopWork(state: BudgetState, work: Pick<ModelCall, 'conversationId' | 'turnId'>,
  stopId: string) {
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
function applyStopConfiguration(state: BudgetState, event: EventEnvelope) {
  const payload = data(event);
  const now = new Date(event.time);
  const reasons: StopReason[] = [];
  const kinds = payload['scope'] === 'global' ? ['monthly', 'daily'] as const : ['monthly'] as const;
  for (const kind of kinds) {
    let value = payload[kind === 'daily' ? 'dailyCeilingCents' : 'ceilingCents'];
    if (value === undefined) {
      function isDaily(limit: StopReason) {
        return limit.scope === 'global' && limit.kind === 'daily';
      }
      if (state.limits.some(isDaily)) {
        continue;
      }
      // Keep the original zero daily limit when older initial settings omit it.
      value = state.dailyCeilingCents;
    }
    const candidateData = { scope: payload['scope'],
      ...(payload['scopeId'] === undefined ? {} : { scopeId: payload['scopeId'] }),
      kind, reason: 'limit_reached', ...periodDates(kind, now), ceilingCents: value,
      settledCents: 0, reservedCents: 0, attemptedBoundCents: 0, configurationId: event.id };
    const candidate = budgetStopReasonSchema.parse(candidateData);
    function isLimit(limit: StopReason) {
      return sameLimit(limit, candidate);
    }
    const prior = state.limits.find(isLimit);
    // Keep an unchanged ceiling's reference so another edit cannot act as Resume.
    if (prior?.ceilingCents === candidate.ceilingCents) {
      continue;
    }
    function otherLimit(limit: StopReason) {
      return !isLimit(limit);
    }
    state.limits = state.limits.filter(otherLimit);
    state.limits.push(candidate);
    const reason = configurationStop(state, candidate, prior, now);
    if (reason) reasons.push(reason);
  }
  if (reasons.length) {
    recordStop(state, event, reasons);
  }
}
function applyExhaustion(state: BudgetState, event: EventEnvelope) {
  const payload = budgetExhaustedDataSchema.parse(event.data);
  if ('stopId' in payload) {
    const stopId = payload.stopId;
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
export type ModelUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number | undefined;
  cacheWriteTokens?: number | undefined;
};
