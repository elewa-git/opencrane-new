/**
 * @file Save when Memory maintenance ran and which facts it has already reviewed.
 *
 * Nightly maintenance reads these records so that it can skip facts that have not changed.
 */
import { parseEventByType } from '@opencrane/events/parse';
import {
  memoryMaintenanceBoundDataSchema,
  memoryMaintenanceRecordedDataSchema,
  MaintenanceEventType,
  MaintenanceAction,
} from '@opencrane/events-memory-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';

/** Check a maintenance event before the transaction and return the update that saves it. */
export function prepareMaintenance(envelope: EventEnvelope)
{
  const parsed = parseEventByType(envelope);
  if (!parsed.success) {
    throw new Error('Invalid saved maintenance event');
  }
  const binding = envelope.type === MaintenanceEventType.Bound;
  const data = binding
    ? memoryMaintenanceBoundDataSchema.parse(envelope.data)
    : memoryMaintenanceRecordedDataSchema.parse(envelope.data);
  /** Replace the scope’s maintenance settings, or add one run and any review it completed. */
  async function applyMaintenance(db: Query, _event: EventEnvelope, position: number)
  {
    const values = [envelope.silo, data.scopeId, JSON.stringify(data), position, envelope.time];
    if (binding) {
      await db.query(`INSERT INTO memory_maintenance_bindings
        (silo, scope_id, data, position, saved_at) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (silo, scope_id) DO UPDATE SET data=$3, position=$4, saved_at=$5`, values);
    } else {
      const runValues = [envelope.silo, data.scopeId, envelope.id,
        JSON.stringify(data), position, envelope.time];
      await db.query(`INSERT INTO memory_maintenance_runs
        (silo, scope_id, event_id, data, position, saved_at)
        VALUES ($1,$2,$3,$4,$5,$6)`, runValues);
      const run = memoryMaintenanceRecordedDataSchema.parse(envelope.data);
      if (run.action === MaintenanceAction.NoChanges) {
        await saveMaintenanceReview(db, envelope.silo, run.scopeId, run);
      }
    }
  }
  return applyMaintenance;
}

/** Identify the review for the entire scope, which has no individual memory id. */
const scopeReviewId = '';

/**
 * Remember what a run without changes has reviewed, so an older run cannot replace a newer review.
 */
async function saveMaintenanceReview(db: Query, silo: string, scopeId: string,
  run: ReturnType<typeof memoryMaintenanceRecordedDataSchema.parse>)
{
  // Keep one review for each fact version and one for the scope's highest reviewed position.
  const references = [{ memoryId: scopeReviewId, position: 0, revision: 0,
    expiresAt: null }, ...run.inputRefs];
  for (const reference of references) {
    const previous = await db.query<{ data: typeof run }>(
      `SELECT data FROM memory_maintenance_reviews
       WHERE silo=$1 AND scope_id=$2 AND memory_id=$3
         AND revision=$4 AND fact_position=$5`,
      [silo, scopeId, reference.memoryId, reference.revision, reference.position]);
    if (previous.rows[0]) {
      const saved = memoryMaintenanceRecordedDataSchema.parse(previous.rows[0].data);
      const replace = reference.memoryId === scopeReviewId
        ? (run.reviewedPosition ?? 0) > (saved.reviewedPosition ?? 0)
        : run.intendedAt >= saved.intendedAt;
      if (!replace) {
        continue;
      }
    }
    await db.query(`INSERT INTO memory_maintenance_reviews
      (silo, scope_id, memory_id, revision, fact_position, data)
      VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (silo, scope_id, memory_id, revision, fact_position) DO UPDATE SET data=$6`,
      [silo, scopeId, reference.memoryId, reference.revision, reference.position,
        JSON.stringify(run)]);
  }
}
