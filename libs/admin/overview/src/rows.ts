/** @file Order administration tasks and continue a checked page across requests. */

import { z } from 'zod';

import { sha256Hex } from '@opencrane/events/digest';
import {
  OverviewAction, OverviewPriority, OverviewSourceName, OverviewSourceStatus,
} from '@opencrane/protocol-organisation-overview/values';

import type { OverviewRow, OverviewSource } from './rows.types.ts';

const fingerprintLength = 64;
const missingEventTime = '';
const cursorEncoding = 'base64url';
const firstPageSize = 20;
const maximumPageSize = 50;

/** Ask Server to refuse a malformed cursor or one that refers to a different result. */
export const invalidOverviewCursor = 'Invalid overview cursor';

const text = z.string();
const fingerprint = text.length(fingerprintLength);
const priorities = Object.values(OverviewPriority);
const priorityField = z.enum(priorities);
const eventTime = text.nullable();
const sourceField = z.enum([
  OverviewSourceName.People,
  OverviewSourceName.Providers,
  OverviewSourceName.Integrations,
  OverviewSourceName.Spending,
  OverviewSourceName.Publication,
  OverviewSourceName.Memory,
  OverviewSourceName.Routines,
]);
const cursorFields = [fingerprint, priorityField, eventTime, sourceField, text] as const;
const cursorSchema = z.tuple(cursorFields);

const rank: Record<OverviewPriority, number> = {
  [OverviewPriority.Unknown]: 0,
  [OverviewPriority.NeedsInput]: 1,
  [OverviewPriority.Failure]: 2,
  [OverviewPriority.Ready]: 3,
};

/** Order by priority and event time, then by source and task ID to resolve ties. */
function compareRows(left: OverviewRow, right: OverviewRow): number
{
  const priority = rank[left.priority] - rank[right.priority];
  if (priority !== 0)
    return priority;
  const first = left.eventAt ?? missingEventTime;
  const second = right.eventAt ?? missingEventTime;
  const time = first.localeCompare(second);
  if (time !== 0)
    return time;
  const source = left.source.localeCompare(right.source);
  if (source !== 0)
    return source;
  return left.id.localeCompare(right.id);
}

/** Detect changed source positions or task ordering before continuing a page. */
function sourceFingerprint(sources: OverviewSource[], sorted: OverviewRow[]): string
{
  const progress: [OverviewSourceName, OverviewSourceStatus, number | null][] = [];
  for (const source of sources)
    progress.push([source.name, source.status, source.checkpoint]);

  const orderedKeys: [OverviewPriority, string | null, OverviewSourceName, string][] = [];
  for (const row of sorted)
    orderedKeys.push([row.priority, row.eventAt, row.source, row.id]);

  // Preserve the two consecutive JSON values in every previously issued cursor.
  const checkpoints = JSON.stringify(progress);
  const order = JSON.stringify(orderedKeys);
  return sha256Hex(checkpoints + order);
}

/** Reject a malformed page reference before using its saved position. */
function decodeCursor(cursor: string | null | undefined)
{
  if (!cursor)
    return undefined;

  try
  {
    const bytes = Buffer.from(cursor, cursorEncoding);
    const value = bytes.toString();
    const fields = cursorSchema.parse(JSON.parse(value));
    const [snapshot, priority, eventAt, source, id] = fields;
    const row: OverviewRow = {
      priority,
      eventAt,
      source,
      id,
      sourceId: id,
      revision: 0,
      action: OverviewAction.ViewEvidence,
      href: '',
    };
    return { snapshot, row };
  }
  catch (cause)
  {
    throw new Error(invalidOverviewCursor, { cause });
  }
}

/** Save the final displayed key with the version of the ordered results. */
function encodeCursor(row: OverviewRow, snapshot: string): string
{
  const key = [snapshot, row.priority, row.eventAt, row.source, row.id];
  const text = JSON.stringify(key);
  const encoded = Buffer.from(text);
  return encoded.toString(cursorEncoding);
}

/** Keep the most urgent row for each recorded action and sort the remaining rows. */
function deduplicatedRows(sources: OverviewSource[]): OverviewRow[]
{
  const byRecord = new Map<string, OverviewRow>();
  for (const source of sources)
  {
    for (const row of source.rows)
    {
      const previous = byRecord.get(row.sourceId);
      if (!previous || compareRows(row, previous) < 0)
        byRecord.set(row.sourceId, row);
    }
  }
  const sorted = [...byRecord.values()];
  sorted.sort(compareRows);
  return sorted;
}

/** Resume strictly after the last displayed row when a cursor was supplied. */
function rowsAfterCursor(sorted: OverviewRow[], after: OverviewRow | undefined)
{
  const remaining: OverviewRow[] = [];
  for (const row of sorted)
  {
    if (!after || compareRows(row, after) > 0)
      remaining.push(row);
  }
  return remaining;
}

/** Report every source so an empty partial result never looks complete. */
function sourceProgress(sources: OverviewSource[])
{
  let allCurrent = true;
  const statuses: Omit<OverviewSource, 'rows'>[] = [];
  for (const source of sources)
  {
    if (source.status !== OverviewSourceStatus.Current)
      allCurrent = false;

    const { name, status, checkpoint, checkedAt } = source;
    const summary = { name, status, checkpoint, checkedAt };
    statuses.push(summary);
  }
  return { allCurrent, statuses };
}

/** Build a bounded task page. Reject invalid sizes or a cursor for changed results. */
export function buildOverview(
  sources: OverviewSource[],
  requestedLimit?: number,
  cursor?: string | null,
)
{
  const limit = requestedLimit ?? firstPageSize;
  if (!Number.isInteger(limit) || limit < 1 || limit > maximumPageSize)
    throw new Error('Invalid overview limit');

  const sorted = deduplicatedRows(sources);
  const snapshot = sourceFingerprint(sources, sorted);
  const after = decodeCursor(cursor);
  if (after && after.snapshot !== snapshot)
    throw new Error(invalidOverviewCursor);

  const remaining = rowsAfterCursor(sorted, after?.row);
  const rows = remaining.slice(0, limit);
  const last = rows.at(-1);
  const next = remaining.length > limit && last ? encodeCursor(last, snapshot) : null;
  const progress = sourceProgress(sources);
  const allClear = progress.allCurrent && sorted.length === 0;
  return { rows, next, allClear, sources: progress.statuses };
}
