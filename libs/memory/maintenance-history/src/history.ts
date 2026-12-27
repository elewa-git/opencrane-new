/** @file Read an authorised page of nightly choices or open a single saved receipt. */
import { createHmac } from 'node:crypto';

import type { z } from 'zod';

import {
  MaintenanceAction,
  MaintenanceReason,
  memoryMaintenanceBoundDataSchema,
  memoryMaintenanceRecordedDataSchema,
} from '@opencrane/events-memory-records';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { memorySnapshot, pageCursor, readCursor } from '@opencrane/memory-history';
import {
  selectMaintenanceInputs,
  type MaintenanceFact,
} from '@opencrane/projections-memory-maintenance';
import {
  MemoryReadReason,
  MemoryReadStatus,
  MemoryScopeKind,
} from '@opencrane/protocol-memory-reads/values';
import { maintenanceDispatch } from '@opencrane/protocol-memory-receipts/values';

import {
  MaintenanceState,
  type CheckedPosition,
  type MaintenancePage,
  type MaintenanceSummary,
  type SavedRun,
  type VisibleState,
} from './history.types.ts';

const maximumRuns = 20;
const maximumPageBytes = 16_384;
const readTimeoutMs = 10_000;
const reviewHourUtc = 2;
const epoch = '1970-01-01T00:00:00Z';
const positionWidth = 16;
const digestWidth = 48;

type StoredBinding = z.input<typeof memoryMaintenanceBoundDataSchema>;
type BindingRow = { data: StoredBinding | null; saved_at: string | null };
type MaintenanceRun = z.output<typeof memoryMaintenanceRecordedDataSchema>;
type RunRecord = { data: z.input<typeof memoryMaintenanceRecordedDataSchema> };
type Snapshot = Awaited<ReturnType<typeof memorySnapshot>>;
type RunResult = SavedRun | { data: null };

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

type FactRow = { memory_id: string; revision: string; expires_at: string | null;
  pinned: boolean; position: string; content_status: string; ciphertext: string };

/** Present the saved revision and availability to the maintenance selector. */
function maintenanceFact(row: FactRow): MaintenanceFact
{
  const encrypted = Buffer.from(row.ciphertext, 'base64');
  return { memoryId: row.memory_id, revision: Number(row.revision),
    expiresAt: row.expires_at, pinned: row.pinned, position: Number(row.position),
    status: row.content_status, encryptedBytes: encrypted.byteLength };
}

/** Keep the event position out of the public reference for a nightly run. */
function positionMask(secret: string): bigint
{
  const hash = createHmac('sha256', secret);
  hash.update('memory-run-position');
  const digest = hash.digest();
  return digest.readBigUInt64BE();
}

/** Give the reader a stable reference without revealing the original night id. */
function runReference(secret: string, row: SavedRun): string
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
function runPosition(secret: string, runId: string): string
{
  const hiddenPosition = BigInt(`0x${runId.slice(0, positionWidth)}`);
  const position = hiddenPosition ^ positionMask(secret);
  if (position < 1n || position > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new MemoryRefused();
  }
  return position.toString();
}

/** Show the saved choice and times without private inputs or an inferred charge. */
function safeRun(secret: string, row: SavedRun)
{
  const run = memoryMaintenanceRecordedDataSchema.parse(row.data);
  return { runId: runReference(secret, row), action: run.action, reason: run.reason,
    intendedAt: run.intendedAt, selectedAt: run.selectedAt, observedAt: row.saved_at,
    money: { status: MemoryReadStatus.Unavailable } };
}

/** Keep later pages with the same requester, scope and version of the read tables. */
function cursorBinding(
  options: MemoryOptions,
  scope: Scope,
  requester: string,
  snapshot: Snapshot,
)
{
  return sha256HexOfJson(['maintenance', options.silo, scope.scopeId, requester,
    snapshot.position, snapshot.generation]);
}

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

/** Bound a page of saved choices and give the next page its own starting position. */
function historyPage(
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

/** Report prepared work and refusals separately from the next scheduled check. */
function visibleMaintenanceStatus(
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
async function factChangeStatus(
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

/** Keep only rows with a matching saved run after the left join. */
function saved(row: RunResult): row is SavedRun
{
  return row.data !== null;
}

/** Read each reviewed revision and the latest result before calculating outstanding work. */
async function reviewHistory(options: MemoryOptions, scope: Scope, checked: CheckedPosition)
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
