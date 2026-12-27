/** @file Choose which changed memory needs a nightly review and record that choice once. */
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { randomBytes } from 'node:crypto';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { history } from '@opencrane/event-store/event-history';
import { memoryErasureHistory } from '@opencrane/projections-memory-key-custody/erasure';
import { selectMaintenanceInputs } from '@opencrane/projections-memory-maintenance';
import { shouldReplaceMemoryRevision } from '@opencrane/projections-memory-facts/revision';
import type { MaintenanceFact } from '@opencrane/projections-memory-maintenance';
import {
  memoryMaintenanceBoundDataSchema,
  memoryMaintenanceRecordedDataSchema,
  memoryValueEventSchema,
  memoryForgottenDataSchema,
} from '@opencrane/events-memory-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Query } from '@opencrane/projections/db';
import { createLogger } from '@opencrane/observability';

const logger = createLogger('nightly-memory');

function currentTime(): Date {
  return new Date();
}

function metadataCustodyStatus() {
  // Select metadata only; dispatch stays disabled and no key is opened here.
  return 'available' as const;
}

function factStatus(fact: MaintenanceFact, scopeId: string, hidden: Set<string>,
  references: ReturnType<typeof memoryReferences>, intendedAt: string): string {
  if (hidden.has(fact.memoryId)) {
    return 'erased';
  }
  if (fact.expiresAt !== null && Date.parse(fact.expiresAt) <= Date.parse(intendedAt)) {
    // Keep due expiry metadata for review without loading the expired value.
    return 'available';
  }
  const reference = { scopeId, memoryId: fact.memoryId, revision: fact.revision };
  return references.current(reference) === 'current' ? 'available' : 'invalid';
}

async function scopeFacts(rows: StoredEvent[], silo: string, scopeId: string,
  intendedAt: string) {
  const erasure = await memoryErasureHistory(rows);
  const hidden = erasure.hidden(silo, scopeId);
  const custody = { status: metadataCustodyStatus };
  const references = memoryReferences(rows, silo, scopeId, custody, Date.parse(intendedAt));
  const facts = new Map<string, MaintenanceFact>();
  let lastChangePosition = 0;
  let lastForgetPosition = 0;
  for (const row of rows) {
    const type = row.event.type;
    if (type !== 'memory.written' && type !== 'memory.corrected' && type !== 'memory.forgotten') {
      continue;
    }
    lastChangePosition = row.sequence;
    if (type === 'memory.forgotten') {
      memoryForgottenDataSchema.parse(row.event.data);
      lastForgetPosition = row.sequence;
      continue;
    }
    const parsed = memoryValueEventSchema.safeParse(row.event);
    if (!parsed.success || !('schemaVersion' in parsed.data.data)) {
      continue;
    }
    const data = parsed.data.data;
    const previous = facts.get(data.memoryId);
    if (!shouldReplaceMemoryRevision(previous?.revision, data.revision)) {
      continue;
    }
    const encryptedBytes = Buffer.from(data.ciphertext, 'base64').byteLength;
    const fact = { memoryId: data.memoryId, revision: data.revision,
      expiresAt: data.expiresAt, pinned: data.pinned, position: row.sequence,
      encryptedBytes, status: 'available' };
    fact.status = factStatus(fact, scopeId, hidden, references, intendedAt);
    facts.set(data.memoryId, fact);
  }
  return { facts: [...facts.values()], lastChangePosition, lastForgetPosition };
}

function nightState(rows: StoredEvent[], date: string) {
  let binding;
  let boundAt = '';
  const unresolvedNights = new Set<string>();
  const runs = [];
  for (const row of rows) {
    if (row.event.type === 'memory.maintenance_bound') {
      binding = memoryMaintenanceBoundDataSchema.parse(row.event.data);
      boundAt = row.event.time;
    }
    if (row.event.type === 'memory.maintenance_recorded') {
      const run = memoryMaintenanceRecordedDataSchema.parse(row.event.data);
      runs.push(run);
      if (run.date === date) {
        return { binding, boundAt, overlap: unresolvedNights.size > 0,
          claimed: true, runs };
      }
      if (run.action === 'due' || run.action === 'prepared' ||
          run.reason === 'qualification_blocked') {
        unresolvedNights.add(run.nightId);
      } else {
        unresolvedNights.delete(run.nightId);
      }
    }
  }
  return { binding, boundAt, overlap: unresolvedNights.size > 0,
    claimed: false, runs };
}

async function recordScope(store: EventStore, silo: string, scopeId: string,
  intendedAt: string, clock: () => Date) {
  const subject = `scope-${scopeId}`;
  const deadline = performance.now() + 10_000;
  const rows = await history(store, subject, silo, deadline);
  const date = intendedAt.slice(0, 10);
  const { binding, boundAt, overlap, claimed, runs } = nightState(rows, date);
  if (claimed) {
    return;
  }
  const boundaryTime = Date.parse(intendedAt);
  if (!binding?.enabled || Date.parse(boundAt) >= boundaryTime) {
    return;
  }
  const scope = await scopeFacts(rows, silo, scopeId, intendedAt);
  const inputs = selectMaintenanceInputs(scope.facts, runs,
    scope.lastChangePosition, scope.lastForgetPosition, intendedAt);
  if (!inputs.dirty) {
    return;
  }
  const revisionFields = [silo, binding.scopeKind, binding.ownerId, scopeId,
    inputs.lastChangePosition, inputs.inputRefs, inputs.reviewedPosition];
  const inputRevision = digest(revisionFields);
  const nightFields = [silo, scopeId, date];
  const nightId = digest(nightFields);
  const batchFields = [silo, scopeId, date, inputRevision];
  const batchKey = digest(batchFields);
  // Read the clock after preparing this scope, so slow reads cannot extend its window.
  const selectedAt = clock();
  let action: 'refused' | 'missed' | 'no_changes' = 'refused';
  let reason: 'qualification_blocked' | 'window_missed' | 'overlap' | null =
    'qualification_blocked';
  if (selectedAt.getTime() >= boundaryTime + 15 * 60_000) {
    action = 'missed';
    reason = 'window_missed';
  } else if (overlap) {
    action = 'missed';
    reason = 'overlap';
  } else if (inputs.inputRefs.length === 0) {
    action = 'no_changes';
    reason = null;
  }
  const selectionTime = selectedAt.toISOString();
  const data = { scopeId, nightId, batchKey, inputRevision, date,
    scopeKind: binding.scopeKind, publicReference: randomBytes(16).toString('hex'),
    bindingRevision: binding.revision, memberId: binding.memberId, acceptedCapCents: 100,
    intendedAt, selectedAt: selectionTime, inputRefs: inputs.inputRefs,
    reviewedPosition: action === 'no_changes' ? scope.lastChangePosition : undefined,
    action, reason };
  const event: EventEnvelope = { id: nightId, type: 'memory.maintenance_recorded', subject, silo,
    source: 'opencrane-nightly', time: selectionTime, commandId: nightId,
    principal: { kind: 'system', id: 'nightly-memory' }, correlation: {}, data };
  const expectedSequence = rows.at(-1)?.sequence ?? 0;
  await claimNight(store, event, expectedSequence);
}

async function claimNight(store: EventStore, event: EventEnvelope, expectedSequence: number) {
  // Claim one night in the event log. Queue retention and SQL rows cannot grant another attempt.
  const command = { event, expectedSequence, historyChecked: true as const };
  const result = await store.append(command);
  if (result.status === 'conflict' || result.status === 'rejected') {
    const deadline = performance.now() + 10_000;
    const current = await history(store, event.subject, event.silo, deadline);
    for (const row of current) {
      if (row.event.id === event.id && row.event.type === event.type) {
        return;
      }
    }
    throw new Error('Nightly scope changed; reconcile the original night on redelivery');
  }
  if (result.status !== 'appended') {
    throw new Error('Nightly intent append unavailable');
  }
}

/**
 * Record at most one review decision for each changed memory scope and night. Nothing is sent to
 * a computer. The scan fails if the memory tables are behind the event log, so the job can retry.
 */
export async function scanNightlyMemory(db: Query, store: EventStore, silo: string,
  occurrence: Date, clock: () => Date = currentTime,
  log: { info(message: string): void } = logger) {
  // Match the memory worker's setting before reading tables it may never have created.
  if (!process.env['MEMORY_KEY_DIRECTORY']?.trim()) {
    log.info('Nightly memory is off');
    return;
  }
  // Keep the original trigger's night even when delivery resumes on a later date.
  const boundary = new Date(occurrence);
  boundary.setUTCHours(2, 0, 0, 0);
  if (boundary.getTime() > occurrence.getTime()) {
    boundary.setUTCDate(boundary.getUTCDate() - 1);
  }
  const intendedAt = boundary.toISOString();
  const position = await store.head();
  const checkpoint = await db.query<{ sequence: string }>(
    "SELECT sequence FROM projection_checkpoints WHERE name='memory'");
  if (Number(checkpoint.rows[0]?.sequence) < position || !checkpoint.rows.length) {
    throw new Error('Nightly memory metadata is behind the event log');
  }
  let cursor = '';
  while (true) {
    const values = [silo, cursor, position];
    const candidates = await db.query<{ scope_id: string }>(
      `SELECT scope_id FROM memory_maintenance_bindings WHERE silo=$1 AND scope_id>$2
       AND position<=$3 ORDER BY scope_id LIMIT 100`, values);
    for (const candidate of candidates.rows) {
      await recordScope(store, silo, candidate.scope_id, intendedAt, clock);
      cursor = candidate.scope_id;
    }
    if (candidates.rows.length < 100) {
      return;
    }
  }
}
