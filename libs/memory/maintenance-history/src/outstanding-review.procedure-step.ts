/** @file Work out whether any facts still need a nightly review and when it could happen. */
import {
  MaintenanceAction, MaintenanceReason, memoryMaintenanceRecordedDataSchema,
} from '@opencrane/events-memory-records';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import {
  selectMaintenanceInputs,
  type MaintenanceFact,
} from '@opencrane/projections-memory-maintenance';
import { MemoryReadReason } from '@opencrane/protocol-memory-reads/values';

import { MaintenanceState, type CheckedPosition, type VisibleState } from './history.types.ts';
import type { FactRow, MaintenanceRun, RunRecord } from './models/maintenance-rows.model.ts';

const reviewHourUtc = 2;
const epoch = '1970-01-01T00:00:00Z';

/** Choose the next 02:00 UTC boundary after both the current time and the saved change. */
function nextNight(now: Date, savedAt: string | null): string
{
  const after = Math.max(now.getTime(), Date.parse(savedAt ?? epoch));
  const boundary = new Date(after);
  boundary.setUTCHours(reviewHourUtc, 0, 0, 0);
  if (boundary.getTime() <= after) {
    boundary.setUTCDate(boundary.getUTCDate() + 1);
  }
  return boundary.toISOString();
}

/** Present the saved revision and availability to the maintenance selector. */
function maintenanceFact(row: FactRow): MaintenanceFact
{
  const encrypted = Buffer.from(row.ciphertext, 'base64');
  return { memoryId: row.memory_id, revision: Number(row.revision),
    expiresAt: row.expires_at, pinned: row.pinned, position: Number(row.position),
    status: row.content_status, encryptedBytes: encrypted.byteLength };
}

/** Report prepared work and refusals separately from the next scheduled check. */
export function visibleMaintenanceStatus(
  run: MaintenanceRun | undefined,
  calculated: VisibleState,
): VisibleState
{
  if (run?.action === MaintenanceAction.Prepared) {
    return MaintenanceState.Preparing;
  }
  if (run?.action === MaintenanceAction.Refused &&
      run.reason !== MaintenanceReason.QualificationBlocked) {
    return MaintenanceState.Refused;
  }
  return calculated;
}

/** Check whether eligible facts changed since the previous saved choice. */
export async function factChangeStatus(
  options: MemoryOptions,
  scope: Scope,
  checked: CheckedPosition,
  runs: MaintenanceRun[],
  savedAt: string | null,
)
{
  const { position, deadline } = checked;
  const facts = await options.db.query<FactRow>(`SELECT memory_id, revision, expires_at,
    pinned, position, content_status, ciphertext FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND position<=$3`,
  [options.silo, scope.scopeId, position], { deadline });
  const changes = await options.db.query<{ position: string; outcome: string }>(
    `SELECT position, outcome FROM memory_changes
     WHERE silo=$1 AND scope_id=$2 AND position<=$3`,
    [options.silo, scope.scopeId, position], { deadline });
  let lastChangePosition = 0;
  let lastForgetPosition = 0;
  for (const change of changes.rows) {
    const changePosition = Number(change.position);
    lastChangePosition = Math.max(lastChangePosition, changePosition);
    if (change.outcome === MemoryReadReason.Forgotten) {
      lastForgetPosition = Math.max(lastForgetPosition, changePosition);
    }
  }
  const factMetadata = facts.rows.map(maintenanceFact);
  const now = new Date();
  const selection = selectMaintenanceInputs(factMetadata, runs,
    lastChangePosition, lastForgetPosition, now.toISOString());
  const status = selection.dirty ? MaintenanceState.Blocked : MaintenanceState.Clean;
  const nextAt = selection.dirty ? nextNight(now, savedAt) : null;
  return { status, nextAt, waitingCount: selection.waitingCount } as const;
}

/** Read each reviewed revision and the latest result before calculating outstanding work. */
export async function reviewHistory(options: MemoryOptions, scope: Scope, checked: CheckedPosition)
{
  const { position, deadline } = checked;
  const reviews = await options.db.query<RunRecord>(
    `SELECT review.data FROM memory_facts fact
     JOIN memory_maintenance_reviews review
       ON review.silo=fact.silo AND review.scope_id=fact.scope_id
       AND review.memory_id=fact.memory_id AND review.revision=fact.revision
       AND review.fact_position=fact.position
     WHERE fact.silo=$1 AND fact.scope_id=$2
     UNION ALL
     SELECT data FROM memory_maintenance_reviews
     WHERE silo=$1 AND scope_id=$2 AND memory_id=''`,
    [options.silo, scope.scopeId], { deadline });
  const reviewedRuns: MaintenanceRun[] = [];
  for (const row of reviews.rows) {
    reviewedRuns.push(memoryMaintenanceRecordedDataSchema.parse(row.data));
  }
  const latest = await options.db.query<RunRecord>(
    `SELECT data FROM memory_maintenance_runs
     WHERE silo=$1 AND scope_id=$2 AND position<=$3
     ORDER BY position DESC LIMIT 1`,
    [options.silo, scope.scopeId, position], { deadline });
  const latestRun = latest.rows[0]
    ? memoryMaintenanceRecordedDataSchema.parse(latest.rows[0].data) : undefined;
  return { reviewedRuns, latestRun };
}
