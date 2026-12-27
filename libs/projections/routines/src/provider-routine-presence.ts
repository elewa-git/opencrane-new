/** @file Tell member and provider reviews whether a silo has any saved routines. */
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';

/** Name what a review may conclude about saved routines. */
export const RoutinePresenceStatus = {
  /** The up-to-date table holds no routine for this installation. */
  Absent: 'absent',
  /** Routines exist, but this version cannot review them. */
  Unsupported: 'unsupported',
} as const;

// PostgreSQL returns these large integers as text.
const savedNumber = z.coerce.number();
const wholeNumber = savedNumber.int();
const count = wholeNumber.nonnegative();
const progressSchema = z.object({ sequence: count, generation: count });
const positionSchema = wholeNumber.positive();

type PresenceStatus = typeof RoutinePresenceStatus[keyof typeof RoutinePresenceStatus];

/** Read the checkpoint and rebuild generation together so they describe the same table. */
async function progress(db: Query, deadline: number)
{
  const queryOptions = { deadline };
  const result = await db.query(`SELECT sequence, generation FROM projection_checkpoints
    JOIN projection_generations USING (name) WHERE name = $1`, ['routines'], queryOptions);
  return progressSchema.parse(result.rows[0]);
}

/** Check whether this silo has any routines without loading their definitions. */
export async function providerRoutinePresence(store: EventStore, db: Query,
  silo: string, deadline: number)
{
  const position = await store.head('routine-*', deadline);
  const before = await progress(db, deadline);
  if (before.sequence < position) {
    throw new Error('Routine presence unavailable');
  }
  const queryOptions = { deadline };
  // Use the silo-position index without fetching definitions or counting every routine.
  const result = await db.query(`SELECT position FROM routines
    WHERE silo = $1 ORDER BY position DESC LIMIT 1`, [silo], queryOptions);
  let status: PresenceStatus = RoutinePresenceStatus.Absent;
  if (result.rows.length > 0) {
    const recordedPosition = positionSchema.parse(result.rows[0]?.['position']);
    if (recordedPosition > position) {
      throw new Error('Routine presence unavailable');
    }
    status = RoutinePresenceStatus.Unsupported;
  }
  /** Recheck the result after a caller prepares a review or a removal. */
  async function checkCurrent(checkDeadline: number)
  {
    const after = await progress(db, checkDeadline);
    const latest = await store.head('routine-*', checkDeadline);
    // Allow unrelated progress, but reject rebuilds and new routine events.
    return after.generation === before.generation && after.sequence >= position && latest === position;
  }
  if (!await checkCurrent(deadline)) {
    throw new Error('Routine presence unavailable');
  }
  return { status, position, generation: before.generation, checkCurrent };
}
