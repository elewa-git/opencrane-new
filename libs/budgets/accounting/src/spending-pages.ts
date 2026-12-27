/**
 * @file Read bounded pages of calls, charges and provider reports from the spending tables.
 *
 * Finance pages and the spending checks use these readers. They do not check who is asking, so the
 * caller must confirm finance access after each read, even when the read fails.
 */
import type { z } from 'zod';
import type { Query } from '@opencrane/projections/db';

import { budgetProjectionVersion, spendingPageTimeoutMs } from './accounting.types.ts';
import type { SpendingCall } from './accounting.types.ts';
import { currentEffectFields, currentEffectSchema } from './current-effects.ts';
import { budgets } from './accounting.ts';
import {
  callSchema, currentPageSchema, effectPageSchema, effectSchema, offset, pageSchema,
} from './spending-row-schemas.ts';

/** Keep both date filters tied to the reservation's original UTC time. */
const dayLength = 10;
const monthLength = 7;

/** Refuse a charge when the reader cannot prove its version and position. */
const currentEffectsUnavailable = 'Current effects unavailable';

/** Check the stored result before returning it to a finance reader. */
function spendingEffect(row: z.input<typeof effectSchema>)
{
  return effectSchema.parse(row);
}

/** Read saved records only. Callers must check finance access after loading, including failures. */
export async function readSpendingEffects(db: Query, silo: string,
  input: z.input<typeof effectPageSchema> = {}, deadline = performance.now() + spendingPageTimeoutMs)
{
  const page = effectPageSchema.parse(input);
  const options = { deadline };
  const progress = await db.query<{ version: number; sequence: string; generation: string }>(
    `SELECT version, sequence, generation FROM projection_versions
      JOIN projection_checkpoints USING (name) JOIN projection_generations USING (name)
      WHERE name = $1`, [budgets.name], options);
  const saved = progress.rows[0];
  if (!saved || saved.version < budgetProjectionVersion) {
    throw new Error('Spending effects unavailable');
  }
  const conditions = ['silo = $1', 'position > $2'];
  const parameters: (string | number)[] = [silo, page.after];
  if (page.permitId !== undefined) {
    parameters.push(page.permitId);
    conditions.push(`permit_id = $${parameters.length}`);
  }
  parameters.push(page.limit + 1);
  const result = await db.query<z.input<typeof effectSchema>>(
    `SELECT silo, event_id AS "eventId", permit_id AS "permitId",
    position, time, type, outcome, cost_cents AS "costCents", settled_cents AS "settledCents",
    resolved_by AS "resolvedBy", change_ref AS "changeRef" FROM model_budget_effects
    WHERE ${conditions.join(' AND ')} ORDER BY position LIMIT $${parameters.length}`,
  parameters, options);
  const selected = result.rows.slice(0, page.limit);
  const rows = selected.map(spendingEffect);
  let next: number | null = null;
  if (result.rows.length > page.limit)
    next = rows.at(-1)!.position;
  return { rows, next, sequence: Number(saved.sequence), generation: Number(saved.generation) };
}

/** Derive the day and month from the original reservation. */
function spendingCall(input: z.input<typeof callSchema>): SpendingCall
{
  const row = callSchema.parse(input);
  return { ...row, day: row.reservedAt.slice(0, dayLength),
    month: row.reservedAt.slice(0, monthLength) };
}

/** Read internal accounting only. Callers must check current finance access after loading. */
export async function readSpendingCalls(db: Query, silo: string,
  input: z.input<typeof pageSchema> = {}, deadline = performance.now() + spendingPageTimeoutMs)
{
  const page = pageSchema.parse(input);
  const options = { deadline };
  const progress = await db.query<{ version: number; sequence: string; generation: string }>(
    `SELECT version, sequence, generation FROM projection_versions
      JOIN projection_checkpoints USING (name) JOIN projection_generations USING (name)
      WHERE name = $1`, [budgets.name], options);
  const saved = progress.rows[0];
  if (!saved || saved.version < budgetProjectionVersion) {
    throw new Error('Spending calls unavailable');
  }
  const conditions = ['silo = $1', 'position > $2'];
  const parameters: (string | number)[] = [silo, page.after];
  if (page.payingGroupId !== undefined) {
    parameters.push(page.payingGroupId);
    conditions.push(`paying_group_id = $${parameters.length}`);
  }
  if (page.assistantId !== undefined) {
    parameters.push(page.assistantId);
    conditions.push(`assistant_id = $${parameters.length}`);
  }
  if (page.month !== undefined) {
    parameters.push(page.month);
    conditions.push(`left(reserved_at, 7) = $${parameters.length}`);
  }
  parameters.push(page.limit + 1);
  const result = await db.query<z.input<typeof callSchema>>(
    `SELECT silo, reservation_id AS "reservationId",
    permit_id AS "permitId", position, paying_group_id AS "payingGroupId",
    assistant_id AS "assistantId", reserved_at AS "reservedAt", held_cents AS "heldCents",
    settled_cents AS "settledCents", evidence FROM model_budget_calls
    WHERE ${conditions.join(' AND ')} ORDER BY position LIMIT $${parameters.length}`,
  parameters, options);
  const selected = result.rows.slice(0, page.limit);
  const rows = selected.map(spendingCall);
  let next: number | null = null;
  if (result.rows.length > page.limit)
    next = rows.at(-1)!.position;
  return { rows, next, sequence: Number(saved.sequence), generation: Number(saved.generation) };
}

/** Refuse a page until the projection covers the requested log position. */
async function currentEffectProgress(db: Query, sequence: number, deadline: number)
{
  const result = await db.query<{ version: number; sequence: string; generation: string }>(
    `SELECT version, sequence, generation FROM projection_versions
      JOIN projection_checkpoints USING (name) JOIN projection_generations USING (name)
      WHERE name = $1`, [budgets.name], { deadline });
  const saved = result.rows[0];
  if (!saved || saved.version < budgetProjectionVersion || Number(saved.sequence) < sequence) {
    throw new Error(currentEffectsUnavailable);
  }
  return { sequence: Number(saved.sequence), generation: Number(saved.generation) };
}
/** Check the saved amount and both positions before returning a row. */
function currentEffect(row: z.input<typeof currentEffectSchema>)
{
  return currentEffectSchema.parse(row);
}
/** Capture the required log position first; check finance access after loading, even on failure. */
export async function readCurrentEffects(db: Query, silo: string, requiredSequence: number,
  input: z.input<typeof currentPageSchema> = {}, deadline = performance.now() + spendingPageTimeoutMs)
{
  offset.parse(requiredSequence);
  const page = currentPageSchema.parse(input);
  const progress = await currentEffectProgress(db, requiredSequence, deadline);
  const result = await db.query<z.input<typeof currentEffectSchema>>(
    `SELECT ${currentEffectFields} FROM model_current_effects
    WHERE silo = $1 AND position > $2 ORDER BY position LIMIT $3`,
  [silo, page.after, page.limit + 1], { deadline });
  const selected = result.rows.slice(0, page.limit);
  const rows = selected.map(currentEffect);
  const after = await currentEffectProgress(db, requiredSequence, deadline);
  if (progress.generation !== after.generation) {
    throw new Error(currentEffectsUnavailable);
  }
  let next: number | null = null;
  if (result.rows.length > page.limit)
    next = rows.at(-1)!.position;
  return { rows, next, ...progress };
}
