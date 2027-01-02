/**
 * @file Keep the current rules for which internet addresses a Computer may reach.
 *
 * The rules come from saved allow and revoke events, so a rebuild gives the same answer.
 */
import { sha256HexOfJson } from '@opencrane/events-digest';
import { egressDestinationDataSchema } from '@opencrane/events-egress';
import type { EgressRule } from '@opencrane/events-egress/types';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';

/**
 * Name the event stream for one person or installation and one address. Writers and readers must
 * use the same name to find earlier choices.
 */
export function egressGrantStream(silo: string, rule: EgressRule) {
  const subjectDigest = sha256HexOfJson([silo, rule.scope, rule.subjectId]);
  const destinationDigest = sha256HexOfJson([rule.host, rule.port]);
  return `egress-grant-${subjectDigest}-${destinationDigest}`;
}
/** Save the latest choice for each address. */
export const egressPolicy: Projection = {
  name: 'egress-policy',
  /** Create the table of current rules. */
  async create(db) {
    await db.query(`CREATE TABLE IF NOT EXISTS egress_policy (
      silo TEXT NOT NULL, subject TEXT NOT NULL, data JSONB NOT NULL,
      allowed BOOLEAN NOT NULL, event_id TEXT NOT NULL, sequence BIGINT NOT NULL,
      event_time TEXT NOT NULL, command_id TEXT NOT NULL, PRIMARY KEY (silo, subject))`);
  },
  /** Remove the table so that a rebuild can start again. */
  async drop(db) {
    await db.query('DROP TABLE IF EXISTS egress_policy');
  },
  /** Save an allow or revoke choice. Throw when the event is on the wrong stream. */
  async apply(db, event, position) {
    if (!['egress.destination_allowed', 'egress.destination_revoked'].includes(event.type)) return;
    const data = egressDestinationDataSchema.parse(event.data);
    if (event.subject !== egressGrantStream(event.silo, data) ||
        (data.scope === 'silo' && data.subjectId !== event.silo)) {
      throw new Error('Wrong egress rule stream');
    }
    const allowed = event.type === 'egress.destination_allowed';
    await db.query(`INSERT INTO egress_policy VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (silo, subject) DO UPDATE SET data = EXCLUDED.data,
        allowed = EXCLUDED.allowed, event_id = EXCLUDED.event_id, sequence = EXCLUDED.sequence,
        event_time = EXCLUDED.event_time, command_id = EXCLUDED.command_id
      WHERE egress_policy.sequence < EXCLUDED.sequence`,
    [event.silo, event.subject, JSON.stringify(data), allowed, event.id, position,
      event.time, event.commandId]);
  },
};
/**
 * Return the latest choice for an address, whether allowed or revoked. Return nothing when nobody
 * has made a choice.
 */
export async function readEgressRule(db: Query, silo: string, rule: EgressRule) {
  const result = await db.query<{ data: unknown; allowed: boolean; sequence: string;
    eventId: string; time: string; commandId: string }>(
    `SELECT data, allowed, sequence, event_id AS "eventId", event_time AS time,
      command_id AS "commandId" FROM egress_policy WHERE silo = $1 AND subject = $2`,
    [silo, egressGrantStream(silo, rule)]);
  const row = result.rows[0];
  if (!row) return undefined;
  return { ...egressDestinationDataSchema.parse(row.data), silo, allowed: row.allowed,
    sequence: Number(row.sequence), eventId: row.eventId, time: row.time, commandId: row.commandId };
}
