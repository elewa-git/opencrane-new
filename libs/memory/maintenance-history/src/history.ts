/** @file Read an authorised page of nightly choices or open a single saved receipt. */
import {
  MaintenanceAction, memoryMaintenanceBoundDataSchema, memoryMaintenanceRecordedDataSchema,
} from '@opencrane/events-memory-records';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { memorySnapshot } from '@opencrane/memory-history';
import { readCursor } from '@opencrane/memory-history/page-cursor';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import { maintenanceDispatch } from '@opencrane/protocol-memory-receipts/values';

import {
  MaintenanceState, type MaintenancePage, type MaintenanceSummary, type SavedRun, type VisibleState,
} from './history.types.ts';
import { cursorBinding, historyPage } from './history-page.logic.ts';
import type { BindingRow, RunResult, Snapshot } from './models/maintenance-rows.model.ts';
import { factChangeStatus, reviewHistory, visibleMaintenanceStatus } from './outstanding-review.procedure-step.ts';
import { runPosition, runReference, safeRun } from './run-reference.logic.ts';

const readTimeoutMs = 10_000;

/** Refuse a result assembled while the scope changed or its tables were rebuilt. */
async function confirmSnapshot(
  options: MemoryOptions,
  scope: Scope,
  saved: Snapshot,
  deadline: number,
)
{
  const current = await memorySnapshot(options, scope, deadline);
  if (current.position !== saved.position || current.generation !== saved.generation) {
    throw new Error('Memory maintenance read table changed');
  }
}

/** Keep only rows with a matching saved run after the left join. */
function saved(row: RunResult): row is SavedRun
{
  return row.data !== null;
}

/** Read the current settings and one page of saved choices from the same snapshot. */
export async function maintenanceStatus(
  options: MemoryOptions,
  scope: Scope,
  requester: string,
  secret: string,
  request: MaintenancePage = {},
)
{
  const { cursor, deadline = performance.now() + readTimeoutMs } = request;
  const snapshot = await memorySnapshot(options, scope, deadline);
  const result = await options.db.query<BindingRow>(
    `SELECT binding.data, binding.saved_at
    FROM projection_checkpoints checkpoint JOIN projection_generations generation USING (name)
    LEFT JOIN memory_maintenance_bindings binding ON binding.silo=$1 AND binding.scope_id=$2
    WHERE checkpoint.name='memory' AND checkpoint.sequence >= $3 AND generation.generation=$4`,
    [options.silo, scope.scopeId, snapshot.position, snapshot.generation], { deadline });
  if (!result.rows[0]) {
    throw new Error('Memory maintenance status unavailable');
  }
  let binding: MaintenanceSummary['binding'] = null;
  let status: VisibleState = MaintenanceState.NotConfigured;
  if (result.rows[0].data !== null) {
    binding = memoryMaintenanceBoundDataSchema.parse(result.rows[0].data);
    if (scope.scopeKind === MemoryScopeKind.Person && binding.memberId !== requester) {
      throw new MemoryRefused();
    }
    status = MaintenanceState.Disabled;
  }
  const bindingValue = cursorBinding(options, scope, requester, snapshot);
  const { offset } = readCursor(secret, bindingValue, cursor);
  const beforePosition = cursor ? offset : snapshot.position + 1;
  // Fetch one more run than a page can show to decide whether a next page exists.
  const runs = await options.db.query<RunResult>(
    `SELECT run.event_id, run.data, run.saved_at, run.position
     FROM projection_checkpoints checkpoint
     JOIN projection_generations generation USING (name)
     LEFT JOIN LATERAL (SELECT event_id, data, saved_at, position
       FROM memory_maintenance_runs WHERE silo=$1 AND scope_id=$2
         AND position<=$3 AND position<$5 ORDER BY position DESC LIMIT 21) run ON true
     WHERE checkpoint.name='memory' AND checkpoint.sequence >= $3
       AND generation.generation=$4`,
    [options.silo, scope.scopeId, snapshot.position, snapshot.generation, beforePosition],
    { deadline });
  if (!runs.rows.length) {
    throw new Error('Memory maintenance history unavailable');
  }
  const checked = { position: snapshot.position, deadline };
  const { reviewedRuns, latestRun } = await reviewHistory(options, scope, checked);
  let waitingCount = 0;
  let nextAt: string | null = null;
  if (binding?.enabled) {
    const state = await factChangeStatus(options, scope, checked,
      reviewedRuns, result.rows[0].saved_at);
    nextAt = state.nextAt;
    waitingCount = state.waitingCount;
    status = visibleMaintenanceStatus(latestRun, state.status);
  }
  const savedRuns = runs.rows.filter(saved);
  const visible: MaintenanceSummary = {
    status, binding, dispatch: maintenanceDispatch, nextAt, waitingCount,
  };
  const page = historyPage(secret, bindingValue, savedRuns, visible);
  await confirmSnapshot(options, scope, snapshot, deadline);
  return page;
}

/** Check the requested reference against the saved run before exposing its receipt. */
export async function maintenanceDetail(
  options: MemoryOptions,
  scope: Scope,
  runId: string,
  secret: string,
  deadline = performance.now() + readTimeoutMs,
)
{
  const snapshot = await memorySnapshot(options, scope, deadline);
  const position = runPosition(secret, runId);
  const result = await options.db.query<RunResult>(
    `SELECT run.event_id, run.data, run.saved_at, run.position
     FROM projection_checkpoints checkpoint
     JOIN projection_generations generation USING (name)
     LEFT JOIN LATERAL (SELECT event_id, data, saved_at, position
       FROM memory_maintenance_runs WHERE silo=$1 AND scope_id=$2
         AND position<=$3 AND position=$5 LIMIT 1) run ON true
     WHERE checkpoint.name='memory' AND checkpoint.sequence >= $3
       AND generation.generation=$4`,
    [options.silo, scope.scopeId, snapshot.position, snapshot.generation, position],
    { deadline });
  if (!result.rows.length) {
    throw new Error('Memory maintenance detail unavailable');
  }
  let detail: ReturnType<typeof safeRun> & { bindingRevision: number;
    memberId: string; rootId: string | null; allowanceCents: number | null;
    startedAt: null } | undefined;
  for (const row of result.rows) {
    if (row.data === null || runReference(secret, row) !== runId) {
      continue;
    }
    const run = memoryMaintenanceRecordedDataSchema.parse(row.data);
    const prepared = run.action === MaintenanceAction.Prepared;
    const allowanceCents = prepared ? run.acceptedCapCents : null;
    detail = { ...safeRun(secret, row), bindingRevision: run.bindingRevision,
      memberId: run.memberId, rootId: run.rootId ?? null, allowanceCents,
      startedAt: null };
  }
  await confirmSnapshot(options, scope, snapshot, deadline);
  if (!detail) {
    throw new MemoryRefused();
  }
  return detail;
}
