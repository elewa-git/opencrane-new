/** @file Order administration tasks and continue a checked page across requests. */

import { createHash } from 'node:crypto';
import { z } from 'zod';

/** Identify the part of the organisation supplying a result. */
export type OverviewName = 'people' | 'providers' | 'integrations' | 'spending' |
  'publication' | 'memory' | 'routines';
/** Name the urgency of a result before ordering the page. */
export type OverviewPriority = 'unknown' | 'needs_input' | 'failure' | 'ready';
type OverviewStatus = 'current' | 'applying' | 'unavailable';

/** Keep a task tied to its saved record when two sources report the same change. */
export interface OverviewRow {
  /** Name the source used to interpret the task. */
  source: OverviewName;
  /** Break ties between tasks of the same priority, time and source. */
  id: string;
  /** Identify repeated reports about the same underlying record. */
  sourceId: string;
  /** Order unresolved outcomes before results already checked. */
  priority: OverviewPriority;
  /** Use the recorded event time when the source supplies one. */
  eventAt: string | null;
  /** Retain the version used to prepare the task. */
  revision: number;
  /** Describe what the person can do next. */
  action: 'check_status' | 'review_tools' | 'view_invitation_links' |
    'view_evidence';
  /** Supply the destination Web must check before offering a link. */
  href: string;
}

/** Keep the progress of one read alongside the tasks it produced. */
export interface OverviewSource {
  /** Name the checked view of organisation activity. */
  name: OverviewName;
  /** Report whether the result is current, catching up or unavailable. */
  status: OverviewStatus;
  /** Keep the last applied event position if the source could report one. */
  checkpoint: number | null;
  /** Tell Web when Server checked this source. */
  checkedAt: string;
  /** List the tasks that could be read, including any from a partial result. */
  rows: OverviewRow[];
}

const cursorSchema = z.tuple([
  z.string().length(64),
  z.enum(['unknown', 'needs_input', 'failure', 'ready']),
  z.string().nullable(),
  z.enum(['people', 'providers', 'integrations', 'spending', 'publication', 'memory', 'routines']),
  z.string(),
]);

const rank: Record<OverviewPriority, number> = {
  unknown: 0, needs_input: 1, failure: 2, ready: 3,
};

/** Order by priority and event time, then by source and task ID to resolve ties. */
function compareRows(left: OverviewRow, right: OverviewRow): number {
  const priority = rank[left.priority] - rank[right.priority];
  if (priority !== 0) return priority;
  const time = (left.eventAt ?? '').localeCompare(right.eventAt ?? '');
  if (time !== 0) return time;
  const source = left.source.localeCompare(right.source);
  if (source !== 0) return source;
  return left.id.localeCompare(right.id);
}

/** Detect changed source positions or task ordering before continuing a page. */
function sourceFingerprint(sources: OverviewSource[], sorted: OverviewRow[]): string {
  const progress = [];
  for (const source of sources) {
    progress.push([source.name, source.status, source.checkpoint]);
  }
  const orderedKeys = [];
  for (const row of sorted) {
    orderedKeys.push([row.priority, row.eventAt, row.source, row.id]);
  }
  const hash = createHash('sha256');
  hash.update(JSON.stringify(progress));
  // Detect expiry-driven row moves even when no saved checkpoint changes.
  hash.update(JSON.stringify(orderedKeys));
  return hash.digest('hex');
}

/** Reject a malformed page reference before using its saved position. */
function decodeCursor(cursor: string | null | undefined): {
  snapshot: string; row: OverviewRow;
} | undefined {
  if (!cursor) return undefined;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    const [snapshot, priority, time, source, id] = cursorSchema.parse(decoded);
    const row: OverviewRow = { priority, eventAt: time, source, id, sourceId: id,
      revision: 0, action: 'view_evidence', href: '' };
    return { snapshot, row };
  } catch {
    throw new Error('Invalid overview cursor');
  }
}

/** Save the final displayed key with the version of the ordered results. */
function encodeCursor(row: OverviewRow, snapshot: string): string {
  const key = [snapshot, row.priority, row.eventAt, row.source, row.id];
  return Buffer.from(JSON.stringify(key)).toString('base64url');
}

/** Keep the most urgent row for each recorded action and sort the remaining rows. */
function deduplicatedRows(sources: OverviewSource[]): OverviewRow[] {
  const byRecord = new Map<string, OverviewRow>();
  for (const source of sources) {
    for (const row of source.rows) {
      const previous = byRecord.get(row.sourceId);
      if (!previous || compareRows(row, previous) < 0) byRecord.set(row.sourceId, row);
    }
  }
  const sorted = [...byRecord.values()];
  sorted.sort(compareRows);
  return sorted;
}

/** Resume strictly after the last displayed row when a cursor was supplied. */
function rowsAfterCursor(sorted: OverviewRow[], after: OverviewRow | undefined) {
  const remaining: OverviewRow[] = [];
  for (const row of sorted) {
    if (!after || compareRows(row, after) > 0) remaining.push(row);
  }
  return remaining;
}

/** Report every source so an empty partial result never looks complete. */
function sourceProgress(sources: OverviewSource[]) {
  let allCurrent = true;
  const statuses = [];
  for (const source of sources) {
    if (source.status !== 'current') allCurrent = false;
    statuses.push({ name: source.name, status: source.status,
      checkpoint: source.checkpoint, checkedAt: source.checkedAt });
  }
  return { allCurrent, statuses };
}

/** Build a bounded task page. Reject invalid sizes or a cursor for changed results. */
export function buildOverview(sources: OverviewSource[], requestedLimit?: number,
  cursor?: string | null) {
  const limit = requestedLimit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error('Invalid overview limit');
  }
  const sorted = deduplicatedRows(sources);
  const snapshot = sourceFingerprint(sources, sorted);
  const after = decodeCursor(cursor);
  if (after && after.snapshot !== snapshot) throw new Error('Invalid overview cursor');
  const remaining = rowsAfterCursor(sorted, after?.row);
  const rows = remaining.slice(0, limit);
  const next = remaining.length > limit ? encodeCursor(rows[rows.length - 1]!, snapshot) : null;
  const progress = sourceProgress(sources);
  const allClear = progress.allCurrent && sorted.length === 0;
  return { rows, next, allClear, sources: progress.statuses };
}
