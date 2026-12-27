/**
 * @file
 * Pass the usage reported by Agent Gateway to the budget writer.
 *
 * The gateway process adds one line to a file for each finished call. This reader saves each line
 * as spending or as a refusal, and remembers how far it has read.
 */
import { AppendStatus } from '@opencrane/event-store-receipts';
import { recordToolObservation } from '@opencrane/tools-mcp-dispatch/records';
import { type FileHandle, open } from 'node:fs/promises';
import { z } from 'zod';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import type { GatewayUsageReporter, UsageCursor } from './gateway.types.ts';
import { observation } from './gateway-log.logic.ts';

/** Record the gateway observation or report usage to the budget writer. */
async function recordUsageLine(actor: GatewayUsageReporter, line: string)
{
  const value = observation.parse(JSON.parse(line));
  if ('toolOutcome' in value) {
    // Keep remote adapter evidence private to the consumed permit's callback.
    await recordToolObservation(actor, value);
  } else if ('reason' in value) {
    const subject = `gateway-${value.id}`;
    const rows = await history(actor.store, subject, actor.silo);
    const eventId = `${value.id}:gateway`;
    /** Avoid saving a second observation when the same line is read again. */
    function alreadyRecorded(row: typeof rows[number])
    {
      return row.event.id === eventId;
    }
    if (rows.some(alreadyRecorded))
      return;
    const payload = { requestId: value.id, outcome: value.outcome, reason: value.reason };
    const event = envelope(actor.silo, subject, 'gateway.observation_recorded', payload, eventId);
    const command = { event, expectedSequence: rows.at(-1)?.sequence ?? 0 };
    const result = await actor.store.append(command);
    if (result.status !== AppendStatus.Appended)
      throw new Error('Gateway evidence unavailable');
  } else {
    await actor.reportUsage(value);
  }
}

/** The Gateway creates its report only after the first usage observation. */
const missingFileCode = 'ENOENT';
const missingUsageFile = z.object({ code: z.literal(missingFileCode) });

/** Keep partial reports for the next poll. On shutdown account for every byte. */
export async function ingestUsage(
  actor: GatewayUsageReporter, file: string, cursor: UsageCursor = { offset: 0 }, final = false,
): Promise<void>
{
  let handle: FileHandle;
  try {
    handle = await open(file, 'r');
  } catch (error) {
    const missing = missingUsageFile.safeParse(error);
    if (missing.success && (!final || cursor.offset === 0))
      return;
    throw error;
  }
  try {
    const details = await handle.stat();
    const size = details.size;
    if (size < cursor.offset)
    {
      if (final)
        throw new Error('Gateway usage file was truncated during shutdown');
      cursor.offset = 0;
    }
    const bytes = Buffer.alloc(size - cursor.offset);
    if (!bytes.length)
      return;
    const result = await handle.read(bytes, 0, bytes.length, cursor.offset);
    const content = bytes.subarray(0, result.bytesRead);
    let start = 0;
    let end = content.indexOf(10, start);
    // Advance past a complete line only after its event has been saved successfully.
    while (end !== -1) {
      const record = content.subarray(start, end);
      const line = record.toString('utf8');
      await recordUsageLine(actor, line);
      cursor.offset += end - start + 1;
      start = end + 1;
      end = content.indexOf(10, start);
    }
    if (final && cursor.offset !== size)
      throw new Error('Gateway usage report incomplete at shutdown');
  } finally {
    await handle.close();
  }
}
