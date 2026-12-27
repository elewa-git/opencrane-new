/** @file Keep the spending tables in step with budget events and reports from the provider. */

import type { z } from 'zod';

import { applyBudget } from '@opencrane/budgets-replay';
import { emptyBudget, stateSchema } from '@opencrane/budgets-replay/snapshot';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { budgetReservedDataSchema } from '@opencrane/events-budgets-records/reservations';
import { EffectEventType } from '@opencrane/events-effects';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { budgetEventPrefix, BudgetEventType } from '@opencrane/events-fields/budget';
import { parseEventByType } from '@opencrane/events/parse';
import { createBudgetCalls, createBudgetEffects, createCurrentEffects }
  from '@opencrane/projections-budgets/tables';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';
import { CallEvidence } from '@opencrane/protocol-models-spending/values';

import type { AccountingWrite, CurrentEffect, SpendingCall } from './accounting.types.ts';
import {
  currentEffectBudget, effectEvidence, effectSubjectPrefix, reportedCharge,
  updateCurrentEffectEvidence,
} from './current-effects.ts';
import { effectSchema } from './spending-row-schemas.ts';

type Reservation = BudgetState['reservations'][number];

const referenceFields = budgetReservedDataSchema.pick({ reservationId: true, permitId: true });
const optionalReferences = referenceFields.partial();
const budgetReferences = optionalReferences.strip();

/** Keep the sender and command together only when the saved resolution matches both. */
async function saveBudgetEffect(db: Query, table: string, event: EventEnvelope, position: number)
{
  if (!parseEventByType(event).success)
    throw new Error('Invalid effect event');
  const fields = readEventFields(event, effectEvidence);
  if (!fields.success)
    throw fields.error;
  const payload = fields.data;
  const { permitId } = payload;
  let resolvedBy: string | null = null;
  let changeRef: string | null = null;
  // Confirm the same server and human binding used by saved resolution receipts.
  if (event.type === EffectEventType.Resolved && event.source === EventSource.Server &&
      event.subject === `${effectSubjectPrefix}${permitId}` && payload.reservationId === permitId &&
      event.principal?.kind === PrincipalKind.Human && payload.resolvedBy === event.principal.id)
  {
    resolvedBy = event.principal.id;
    changeRef = event.commandId ?? null;
  }
  const row = effectSchema.parse({ silo: event.silo, eventId: event.id, permitId, position,
    time: event.time, type: event.type, outcome: payload.outcome ?? null,
    costCents: payload.costCents ?? null, settledCents: payload.settledCents ?? null,
    resolvedBy, changeRef });
  // Keep conflicting observations as separate records; redelivery keeps the original position.
  await db.query(`INSERT INTO ${table} VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    ON CONFLICT (silo, event_id) DO NOTHING`, [row.silo, row.eventId, row.permitId,
    row.position, row.time, row.type, row.outcome, row.costCents, row.settledCents,
    row.resolvedBy, row.changeRef]);
  return payload;
}

/** Distinguish an uncertain charge from a confirmed release of the hold. */
function evidenceFor(reservation: Reservation): SpendingCall['evidence']
{
  if (reservation.outcomeUnknown)
    return CallEvidence.Unknown;
  if (reservation.outcome === CallEvidence.NotDispatched)
    return CallEvidence.NotDispatched;
  if (reservation.settledCents !== undefined)
    return CallEvidence.Settled;
  return CallEvidence.Held;
}
/** Update the reported charge without moving a call to the day its receipt arrived. */
async function saveBudgetCall(write: AccountingWrite, table: string, position: number,
  permitId: string, reservation: Reservation)
{
  const { db, silo } = write;
  const evidence = evidenceFor(reservation);
  // Preserve the reservation's original position and attribution on later settlement.
  await db.query(`INSERT INTO ${table} VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT (silo, reservation_id) DO UPDATE SET
      held_cents = $8, settled_cents = $9, evidence = $10`,
  [silo, reservation.id, permitId, position, reservation.call.payingGroupId ?? null,
    reservation.call.assistantId, reservation.time, 0,
    reportedCharge(reservation), evidence]);
}

/** Save the updated budget and its permit together before advancing the checkpoint. */
async function saveBudgetState(write: AccountingWrite, table: string, currentTable: string,
  state: BudgetState, current: ReturnType<typeof currentEffectBudget> | undefined)
{
  const { db, silo } = write;
  const savedState = JSON.stringify(state);
  if (!current) {
    await db.query(`INSERT INTO ${table} VALUES ($1, $2)
      ON CONFLICT (silo) DO UPDATE SET state = $2`, [silo, savedState]);
    return;
  }
  // Save both validated records in one round trip; keep all money rules in TypeScript.
  await db.query(`WITH saved_budget AS (
    INSERT INTO ${table} VALUES ($1, $2)
    ON CONFLICT (silo) DO UPDATE SET state = $2
  ) INSERT INTO ${currentTable} VALUES ($1, $3, $4, $5)
    ON CONFLICT (silo, permit_id) DO UPDATE SET position = $4, data = $5`,
  [silo, savedState, current.permitId, current.position, JSON.stringify(current)]);
}

/** Build the budget summary and the separate tables used to look up calls and their outcomes. */
function budgetProjection(name: string, table: string): Projection
{
  const callsTable = table.replace('model_budgets', 'model_budget_calls');
  const effectsTable = table.replace('model_budgets', 'model_budget_effects');
  const currentTable = table.replace('model_budgets', 'model_current_effects');
  /** Create the related spending indexes for the selected set of budget tables. */
  async function create(db: Query)
  {
    await db.query(`CREATE TABLE IF NOT EXISTS ${table}
      (silo TEXT PRIMARY KEY, state JSONB NOT NULL)`);
    await createBudgetCalls(db, callsTable);
    await createBudgetEffects(db, effectsTable);
    await createCurrentEffects(db, currentTable);
  }
  /** Remove all four tables together so replay cannot mix generations. */
  async function drop(db: Query)
  {
    await db.query(`DROP TABLE IF EXISTS ${table}, ${callsTable}, ${effectsTable}, ${currentTable}`);
  }
  /**
   * Keep each permit’s current status in step with both spending changes and reports from the
   * provider.
   */
  async function apply(db: Query, event: EventEnvelope, position: number)
  {
    if (event.type === EffectEventType.Observed || event.type === EffectEventType.Uncertain ||
        event.type === EffectEventType.Resolved)
    {
      const evidence = await saveBudgetEffect(db, effectsTable, event, position);
      await updateCurrentEffectEvidence(db, currentTable, event, position, evidence);
      return;
    }
    if (!event.type.startsWith(budgetEventPrefix))
      return;
    if (!parseEventByType(event).success)
      throw new Error('Invalid budget event');
    const references = readEventFields(event, budgetReferences);
    if (!references.success)
      throw references.error;
    const payload = references.data;
    const rows = await db.query<{ state: z.input<typeof stateSchema> | null;
      current: CurrentEffect | null;
      budgetSilo: string | null; effectPermitId: string | null }>(
      `SELECT budget.state, budget.silo AS "budgetSilo", effect.data AS current,
        effect.permit_id AS "effectPermitId" FROM (SELECT $1::text AS silo) requested
        LEFT JOIN ${table} budget ON budget.silo = requested.silo
        LEFT JOIN ${currentTable} effect
          ON effect.silo = requested.silo AND effect.permit_id = $2`,
    [event.silo, payload.reservationId ?? null]);
    const saved = rows.rows[0]!;
    const state = saved.budgetSilo === null ? emptyBudget() : stateSchema.parse(saved.state);
    applyBudget(state, event, position);
    const write = { db, silo: event.silo };
    let current: ReturnType<typeof currentEffectBudget> | undefined;
    if (event.type === BudgetEventType.Reserved || event.type === BudgetEventType.Settled)
    {
      /** Use the saved reservation identity when applying a hold or charge. */
      function matches(reservation: BudgetState['reservations'][number])
      {
        return reservation.id === payload.reservationId;
      }
      const reservation = state.reservations.find(matches)!;
      const permitId = budgetReservedDataSchema.shape.permitId.parse(payload.permitId);
      await saveBudgetCall(write, callsTable, position, permitId, reservation);
      const previous = saved.effectPermitId === null ? undefined : saved.current;
      current = currentEffectBudget(previous, event.silo, position, reservation);
    }
    await saveBudgetState(write, table, currentTable, state, current);
  }
  return { name, create, drop, apply };
}

/** Read and update the spending tables used by the installed projection. */
export const budgets = budgetProjection('model-budgets', 'model_budgets');

/** Rebuild into temporary tables while operators verify the installed balances. */
export const replayBudgets = budgetProjection('model-budgets-replay', 'model_budgets_replay');
