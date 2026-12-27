/** @file Fit saved nightly choices into one page and sign the reference to the next. */
import { sha256HexOfJson } from '@opencrane/events-digest';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { pageCursor } from '@opencrane/memory-history/page-cursor';

import type { MaintenanceSummary, SavedRun } from './history.types.ts';
import type { Snapshot } from './models/maintenance-rows.model.ts';
import { safeRun } from './run-reference.logic.ts';

const maximumRuns = 20;
const maximumPageBytes = 16_384;

/** Keep later pages with the same requester, scope and version of the read tables. */
export function cursorBinding(
  options: MemoryOptions,
  scope: Scope,
  requester: string,
  snapshot: Snapshot,
)
{
  return sha256HexOfJson(['maintenance', options.silo, scope.scopeId, requester,
    snapshot.position, snapshot.generation]);
}

/** Bound a page of saved choices and give the next page its own starting position. */
export function historyPage(
  secret: string,
  binding: string,
  rows: SavedRun[],
  status: MaintenanceSummary,
)
{
  const history: ReturnType<typeof safeRun>[] = [];
  let lastPosition = 0;
  for (let index = 0; index < rows.length; index++) {
    if (history.length === maximumRuns) {
      break;
    }
    const row = rows[index]!;
    const next = safeRun(secret, row);
    const position = Number(row.position);
    const trial = { ...status, history: [...history, next],
      nextCursor: pageCursor(secret, binding, position, new Date(0)) };
    if (Buffer.byteLength(JSON.stringify(trial)) > maximumPageBytes) {
      break;
    }
    history.push(next);
    lastPosition = position;
  }
  if (history.length === 0 && rows.length > 0) {
    throw new Error('Memory maintenance page unavailable');
  }
  let nextCursor: string | null = null;
  if (history.length < rows.length) {
    nextCursor = pageCursor(secret, binding, lastPosition, new Date(0));
  }
  return { ...status, history, nextCursor };
}
