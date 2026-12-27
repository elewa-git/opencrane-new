/** @file Give each nightly run a reference that hides its position in the event log. */
import { createHmac } from 'node:crypto';

import { memoryMaintenanceRecordedDataSchema } from '@opencrane/events-memory-records';
import { MemoryRefused } from '@opencrane/memory';
import { MemoryReadStatus } from '@opencrane/protocol-memory-reads/values';

import type { SavedRun } from './history.types.ts';

const positionWidth = 16;
const digestWidth = 48;

/** Keep the event position out of the public reference for a nightly run. */
function positionMask(secret: string): bigint
{
  const hash = createHmac('sha256', secret);
  hash.update('memory-run-position');
  const digest = hash.digest();
  return digest.readBigUInt64BE();
}

/** Give the reader a stable reference without revealing the original night id. */
export function runReference(secret: string, row: SavedRun): string
{
  // Keep older deterministic night ids out of URLs and responses.
  const hiddenPosition = BigInt(row.position) ^ positionMask(secret);
  const positionHex = hiddenPosition.toString(16);
  const positionPart = positionHex.padStart(positionWidth, '0');
  const hash = createHmac('sha256', secret);
  hash.update(`memory-run:${row.event_id}`);
  const digest = hash.digest('hex');
  const referenceDigest = digest.slice(0, digestWidth);
  return `${positionPart}${referenceDigest}`;
}

/** Refuse references that cannot address an event at a valid position. */
export function runPosition(secret: string, runId: string): string
{
  const hiddenPosition = BigInt(`0x${runId.slice(0, positionWidth)}`);
  const position = hiddenPosition ^ positionMask(secret);
  if (position < 1n || position > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new MemoryRefused();
  }
  return position.toString();
}

/** Show the saved choice and times without private inputs or an inferred charge. */
export function safeRun(secret: string, row: SavedRun)
{
  const run = memoryMaintenanceRecordedDataSchema.parse(row.data);
  return { runId: runReference(secret, row), action: run.action, reason: run.reason,
    intendedAt: run.intendedAt, selectedAt: run.selectedAt, observedAt: row.saved_at,
    money: { status: MemoryReadStatus.Unavailable } };
}
