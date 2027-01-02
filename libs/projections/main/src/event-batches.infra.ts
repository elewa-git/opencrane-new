/**
 * @file Apply one event, or a group of adjacent reply pieces, with the saved position.
 *
 * The runner calls these inside a transaction. The rows, the event receipts and the new position
 * then commit together, so a retry cannot apply an event twice.
 */
import type { StoredEvent } from "@opencrane/event-store/contract";
import { ComputerReportType } from '@opencrane/events-conversations-reports';

import type { Query } from "./db.ts";
import type { Projection } from './models/projection.model.ts';

/** Save one event unless it was already applied. Throw when an earlier event is missing. */
export async function applyPreparedEvent(
  tx: Query, projection: Projection, stored: StoredEvent, applyEvent: Projection['apply'],
): Promise<number>
{
  const checkpoint = await tx.query<{ sequence: string | number }>(
    "SELECT sequence FROM projection_checkpoints WHERE name = $1", [projection.name],
  );
  const sequence = Number(checkpoint.rows[0]?.sequence);
  if (!Number.isSafeInteger(sequence)) {
    throw new Error("Projection is not initialised");
  }
  if (stored.sequence <= sequence) {
    return sequence;
  }
  if (stored.sequence !== sequence + 1) {
    throw new Error("Event sequence gap");
  }
  const event = stored.event;
  const seen = await tx.query(
    "SELECT event_id FROM projection_events WHERE projection = $1 AND event_id = $2",
    [projection.name, event.id],
  );
  if (!seen.rows.length) {
    await applyEvent(tx, event, stored.sequence);
    await tx.query("INSERT INTO projection_events VALUES ($1, $2)", [projection.name, event.id]);
  }
  await tx.query("UPDATE projection_checkpoints SET sequence = $2 WHERE name = $1",
    [projection.name, stored.sequence]);
  return stored.sequence;
}

/** Group only adjacent reply pieces. Never wait for an event beyond the captured history. */
export async function* replyBatches(events: AsyncIterable<StoredEvent>)
{
  let batch: StoredEvent[] = [];
  let bytes = 0;
  for await (const stored of events) {
    const streamed = stored.event.type === ComputerReportType.MessageDelta;
    const size = Buffer.byteLength(JSON.stringify(stored.event));
    if (batch.length && (!streamed || batch.length === 64 || bytes + size > 524_288)) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    if (!streamed) {
      yield [stored];
      continue;
    }
    batch.push(stored);
    bytes += size;
  }
  if (batch.length) {
    yield batch;
  }
}

/**
 * Save a group of reply pieces in order and skip any that were already applied. Return the new
 * position, or throw when an event is missing.
 */
export async function applyReplyBatch(tx: Query, projection: Projection,
  batch: StoredEvent[], apply: Projection['apply'][]): Promise<number>
{
  const checkpoint = await tx.query<{ sequence: string | number }>(
    'SELECT sequence FROM projection_checkpoints WHERE name = $1', [projection.name]);
  let sequence = Number(checkpoint.rows[0]?.sequence);
  if (!Number.isSafeInteger(sequence)) {
    throw new Error('Projection is not initialised');
  }
  const ids = batch.map(eventId);
  const receipts = await tx.query<{ event_id: string }>(
    'SELECT event_id FROM projection_events WHERE projection = $1 AND event_id = ANY($2::text[])',
    [projection.name, ids]);
  const savedIds = receipts.rows.map(receiptId);
  const seen = new Set(savedIds);
  const added: string[] = [];
  const pending: StoredEvent[] = [];
  for (let index = 0; index < batch.length; index += 1) {
    const stored = batch[index]!;
    // Recheck under the lock: another runner may already have committed this group.
    if (stored.sequence <= sequence) {
      continue;
    }
    if (stored.sequence !== sequence + 1) {
      throw new Error('Event sequence gap');
    }
    if (!seen.has(stored.event.id)) {
      if (projection.applyReplies) {
        pending.push(stored);
      } else {
        const applyEvent = apply[index]!;
        await applyEvent(tx, stored.event, stored.sequence);
      }
      seen.add(stored.event.id);
      added.push(stored.event.id);
    }
    sequence = stored.sequence;
  }
  if (pending.length && projection.applyReplies) {
    await projection.applyReplies(tx, pending);
  }
  if (added.length) {
    await tx.query('INSERT INTO projection_events SELECT $1, unnest($2::text[])',
      [projection.name, added]);
  }
  await tx.query('UPDATE projection_checkpoints SET sequence = $2 WHERE name = $1',
    [projection.name, sequence]);
  return sequence;
}

/** Read the id used to recognise an event that was already applied. */
function eventId(stored: StoredEvent): string {
  return stored.event.id;
}

/** Read the event id from a saved receipt. */
function receiptId(row: { event_id: string }): string {
  return row.event_id;
}
