/** @file Combine budget entries and provider reports without losing evidence of a conflict. */

import { z } from 'zod';

import type { BudgetState } from '@opencrane/budgets-replay/types';
import {
  EffectEventType, effectObservedDataSchema, effectResolvedDataSchema,
} from '@opencrane/events-effects';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';
import { EffectState } from '@opencrane/protocol-models-spending/values';

/** Match the stream that records reports and resolutions for one permit. */
export const effectSubjectPrefix = 'effect-';

const observed = effectObservedDataSchema.shape;
const resolved = effectResolvedDataSchema.shape;

/** Accept either an observed result or the decision that resolves a disputed charge. */
export const effectOutcome = z.enum([...observed.outcome.options, ...resolved.outcome.options]);

/** Keep the checked fields shared by report history and current charges. */
export const effectEvidence = z.object({
  permitId: observed.permitId,
  reservationId: resolved.reservationId.optional(),
  resolvedBy: resolved.resolvedBy.optional(),
  outcome: effectOutcome.optional(),
  costCents: observed.costCents.optional(),
  settledCents: resolved.settledCents.optional(),
});

type Resolution = Pick<z.infer<typeof effectResolvedDataSchema>, 'outcome' | 'settledCents'>;
type ChargeState = typeof EffectState[keyof typeof EffectState];

/**
 * Return no amount for a pending report. An uncertain zero is a placeholder and must stay
 * distinct from a confirmed free call.
 */
export function reportedCharge(reservation: BudgetState['reservations'][number])
{
  if (reservation.outcomeUnknown && reservation.settledCents === 0)
    return null;
  return reservation.settledCents ?? null;
}

/**
 * Compare reported amounts with the saved resolution so conflicting evidence remains visible
 * during review.
 */
export function currentEffectState(outcomeUnknown: boolean, settledCents: number | null,
  amounts: number[], resolution: Resolution | undefined)
{
  let conflict = outcomeUnknown && settledCents !== null;
  for (const amount of amounts) {
    if (amount !== amounts[0] || (resolution && amount !== resolution.settledCents)) {
      conflict = true;
    }
  }
  let state: ChargeState;
  if (conflict || (!resolution && settledCents === null)) {
    state = EffectState.OutcomeUnknown;
  } else if (settledCents === null) {
    state = EffectState.ResolutionPending;
  } else if (resolution?.outcome === EffectState.Released) {
    state = EffectState.Released;
  } else {
    state = EffectState.Settled;
  }
  return { state, conflict };
}

const text = z.string();
const nullableText = text.nullable();
const integer = z.int();
const nonnegative = integer.nonnegative();
const positionNumber = z.coerce.number<string | number>();
const integerPosition = positionNumber.int();
const savedPosition = integerPosition.nonnegative();
const outcomeStates = [
  EffectState.OutcomeUnknown, EffectState.ResolutionPending,
  EffectState.Released, EffectState.Settled,
] as const;

/** Check the current charge and both positions before the page reader can display it. */
export const currentEffectSchema = z.object({
  silo: text, permitId: text, position: savedPosition,
  payingGroupId: nullableText, assistantId: nullableText, reservedAt: text,
  heldCents: nonnegative, settledCents: nonnegative.nullable(),
  state: z.enum(outcomeStates),
  conflict: z.boolean(), budgetPosition: nonnegative, effectPosition: nonnegative,
});
const savedAmounts = z.array(nonnegative);
/** Retain only the minimum and maximum reported charge. */
const amountExtremes = 2;
const storedResolution = z.object({
  outcome: resolved.outcome,
  settledCents: resolved.settledCents,
});
const storedSchema = currentEffectSchema.extend({
  amounts: savedAmounts.max(amountExtremes), outcomeUnknown: z.boolean(),
  resolution: storedResolution.optional(),
});
type CurrentEffect = z.infer<typeof storedSchema>;

/** Select public amounts and positions without returning internal evidence or resolutions. */
export const currentEffectFields = `silo, permit_id AS "permitId", position,
  data->'payingGroupId' AS "payingGroupId", data->'assistantId' AS "assistantId",
  data->'reservedAt' AS "reservedAt", data->'heldCents' AS "heldCents",
  data->'settledCents' AS "settledCents", data->'state' AS state, data->'conflict' AS conflict,
  data->'budgetPosition' AS "budgetPosition", data->'effectPosition' AS "effectPosition"`;

/** Look up the latest report by its silo and permit before applying new evidence. */
async function loadCurrentEffect(db: Query, table: string, silo: string, permitId: string)
{
  const result = await db.query<{ data: CurrentEffect }>(
    `SELECT data FROM ${table} WHERE silo = $1 AND permit_id = $2`, [silo, permitId]);
  return currentEffect(result.rows[0]?.data, silo, permitId);
}
/** Retain early evidence even when the corresponding reservation has yet to arrive. */
function currentEffect(saved: CurrentEffect | null | undefined, silo: string, permitId: string)
{
  if (saved !== undefined) {
    return storedSchema.parse(saved);
  }
  // Keep early evidence until its reservation arrives; position zero is never listed.
  const initial = { silo, permitId, position: 0, payingGroupId: null,
    assistantId: null, reservedAt: '', heldCents: 0, settledCents: null,
    state: EffectState.OutcomeUnknown, conflict: false, budgetPosition: 0, effectPosition: 0,
    amounts: [], outcomeUnknown: false };
  return storedSchema.parse(initial);
}
/** Check the outcome against all retained amounts before saving the row. */
function checkedCurrentEffect(row: CurrentEffect)
{
  const status = currentEffectState(row.outcomeUnknown, row.settledCents,
    row.amounts, row.resolution);
  const updated = { ...row, ...status };
  return storedSchema.parse(updated);
}
/** Keep one outcome per permit while preserving its first reservation position. */
async function saveCurrentEffect(db: Query, table: string, row: CurrentEffect)
{
  const saved = checkedCurrentEffect(row);
  await db.query(`INSERT INTO ${table} VALUES ($1, $2, $3, $4)
    ON CONFLICT (silo, permit_id) DO UPDATE SET position = $3, data = $4`,
  [row.silo, row.permitId, row.position, JSON.stringify(saved)]);
}
/**
 * Apply a newer budget entry once and keep the original payer, assistant and date for later
 * charges.
 */
export function currentEffectBudget(saved: CurrentEffect | null | undefined, silo: string,
  position: number, reservation: BudgetState['reservations'][number])
{
  const row = currentEffect(saved, silo, reservation.id);
  if (position <= row.budgetPosition) {
    return undefined;
  }
  if (row.position === 0) {
    row.position = position;
    row.payingGroupId = reservation.call.payingGroupId ?? null;
    row.assistantId = reservation.call.assistantId;
    row.reservedAt = reservation.time;
  }
  row.heldCents = 0;
  row.settledCents = reportedCharge(reservation);
  row.outcomeUnknown = reservation.outcomeUnknown === true;
  row.budgetPosition = position;
  return checkedCurrentEffect(row);
}
/** Ignore repeated reports and keep the evidence that can change a charge. */
export async function updateCurrentEffectEvidence(db: Query, table: string,
  event: EventEnvelope, position: number, evidence: z.infer<typeof effectEvidence>)
{
  // Use the stream read by readEffect to identify the permit.
  if (!event.subject.startsWith(effectSubjectPrefix)) {
    return;
  }
  const permitId = event.subject.slice(effectSubjectPrefix.length);
  const row = await loadCurrentEffect(db, table, event.silo, permitId);
  if (position <= row.effectPosition) {
    return;
  }
  if (event.type === EffectEventType.Observed)
  {
    const amount = observed.costCents.parse(evidence.costCents);
    const amounts = [...row.amounts, amount];
    // Retain only the extremes needed to detect conflicts, regardless of history size.
    row.amounts = [Math.min(...amounts), Math.max(...amounts)];
  }
  else if (event.type === EffectEventType.Resolved)
  {
    row.resolution = storedSchema.shape.resolution.parse(evidence);
  }
  row.effectPosition = position;
  await saveCurrentEffect(db, table, row);
}
