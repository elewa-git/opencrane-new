/** @file Show administrators who may use a model and whether recent changes are in force. */
import type { Query } from '@opencrane/projections/db';
import type { ModelGrantState } from '@opencrane/projections-models-access';

/** Describe whether a person has a direct grant or access through a group or assistant. */
function sourceFor(kind: 'member' | 'team' | 'assistant') {
  if (kind === 'member') return 'direct' as const;
  if (kind === 'team') return 'group' as const;
  return 'assistant' as const;
}

/** Show only the saved grant details and whether the tables have reached this change. */
function publicGrantRow(row: ModelGrantState, checkpoint: number) {
  let projection: 'current' | 'applying';
  if (checkpoint >= row.position) {
    projection = 'current';
  } else {
    projection = 'applying';
  }
  return {
    granteeKind: row.granteeKind,
    granteeId: row.granteeId,
    displayName: row.displayName,
    source: sourceFor(row.granteeKind),
    state: row.state,
    eventId: row.eventId,
    eventTime: row.eventTime,
    projection,
    sequence: row.position,
  };
}

/** Use the earliest position reached by all three tables that supply the access list. */
async function projectionCheckpoint(db: Query) {
  // Use the slowest table. Show zero if a checkpoint is missing so the response stays applying.
  const result = await db.query<{ sequence: string | number; count: number }>(
    `SELECT MIN(sequence) AS sequence, COUNT(*)::int AS count FROM projection_checkpoints
      WHERE name = ANY($1::text[])`, [['members', 'groups', 'model-access']]);
  if (result.rows[0]?.count !== 3) return 0;
  return Number(result.rows[0]?.sequence ?? 0);
}

/** Compare progress with the event position captured for this request. */
function projectionStatus(checkpoint: number, position: number) {
  return { content: checkpoint >= position ? 'current' as const : 'applying' as const,
    sequence: checkpoint };
}

export { publicGrantRow, projectionCheckpoint, projectionStatus };
