/** @file Match a limit change to its saved command before the writer appends it. */

import { isDeepStrictEqual } from 'node:util';

import { applyBudget } from '@opencrane/budgets-replay';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { CeilingStop } from '@opencrane/protocol-models-budgets/choices';

import type { CeilingChange, CeilingInput, CeilingWriter } from './ceiling.types.ts';

/** Bound the history read before the caller starts checking access to a new change. */
const preparationTimeoutMs = 10_000;

/** The command has no saved receipt. Check access and sequence again before writing. */
const readyToSave = 'ready' as const;

/** Report a stop request only when it appears in the saved budget state. */
export function ceilingReceipt(row: StoredEvent, state: BudgetState)
{
  const payload = budgetCeilingSetDataSchema.parse(row.event.data);
  /** Match the stop to this change even when other limits have also changed. */
  function matchesStop(stop: BudgetState['stops'][number])
  {
    return stop.id === row.event.id;
  }
  const savedStop = state.stops.find(matchesStop);
  // Report the saved stop request, never completion without termination evidence.
  const stop = savedStop
    ? { status: CeilingStop.Stopping, stopId: savedStop.id }
    : { status: CeilingStop.NotRecorded };
  const receipt = { commandId: row.event.commandId, eventId: row.event.id,
    sequence: row.sequence, time: row.event.time, ...payload, stop };
  return { status: AppendStatus.Appended, receipt };
}

/** Rebuild the receipt from saved events after the writer has restarted. */
export function ceilingReceiptFromHistory(row: StoredEvent, rows: StoredEvent[])
{
  const state = emptyBudget();
  for (const saved of rows) {
    applyBudget(state, saved.event, saved.sequence);
  }
  return ceilingReceipt(row, state);
}

/** Check for a saved command before checking access for a new write. */
export async function prepareCeilingChange(
  actor: CeilingWriter,
  raw: CeilingInput, commandId: string,
  fresh?: (newCommand?: boolean) => Promise<void>,
  deadline = performance.now() + preparationTimeoutMs,
)
{
  const payload = budgetCeilingSetDataSchema.parse(raw);
  const subject = `budget-${actor.silo}`;
  const rows = await history(actor.store, subject, actor.silo, deadline);
  /** Use the command ID to recognise retries after a lost reply. */
  function matchesCommand(row: StoredEvent)
  {
    return row.event.commandId === commandId;
  }
  const prior = rows.find(matchesCommand);
  let receipt: ReturnType<typeof ceilingReceipt> | undefined;
  if (prior?.event.type === BudgetEventType.CeilingSet && prior.event.subject === subject &&
      isDeepStrictEqual(prior.event.data, payload)) {
    // A replacement writer may have recorded a stop for the same change.
    receipt = ceilingReceiptFromHistory(prior, rows);
  }
  // Start the caller's write check only after reading history.
  // Keep saved retries independent of choices that have since become unavailable.
  await fresh?.(!prior);
  if (prior)
    return receipt ?? { status: AppendStatus.Conflict };
  const sequence = rows.at(-1)?.sequence ?? 0;
  return { status: readyToSave, payload, sequence };
}

/** Check changes since preparation without accepting events beyond the writer’s position. */
export async function readQueuedCeilingReceipt(
  actor: CeilingWriter,
  payload: CeilingChange, commandId: string, preparedSequence: number, deadline: number,
)
{
  if (preparedSequence >= actor.state.sequence)
    return undefined;
  const subject = `budget-${actor.silo}`;
  // Read only writes applied since preparation; keep full history outside the access deadline.
  const rows = actor.store.readStream(subject, preparedSequence + 1, deadline);
  for await (const row of rows) {
    if (row.event.silo !== actor.silo || row.event.subject !== subject) {
      throw new Error('Budget receipt mismatch');
    }
    if (row.sequence > actor.state.sequence)
      break;
    if (row.event.commandId !== commandId)
      continue;
    if (row.event.type === BudgetEventType.CeilingSet &&
        isDeepStrictEqual(row.event.data, payload)) {
      return ceilingReceipt(row, actor.state);
    }
    return { status: AppendStatus.Conflict };
  }
  return undefined;
}
