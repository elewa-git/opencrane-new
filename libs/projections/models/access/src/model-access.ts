/** @file Rebuild model grants and recipient names for the access list shown to admins. */
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { GrantEventType, GrantState } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import type { GrantRecipientKind, RecordedGrantState } from '@opencrane/events-grants/types';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';

/** Describe the latest saved grant for one model and recipient. */
export type ModelGrantState = {
  /** Distinguish members, teams and assistants with the same identifier. */
  granteeKind: GrantRecipientKind;
  /** Identify the recipient within its kind. */
  granteeId: string;
  /** Show the current recipient name or fall back to the recorded identifier. */
  displayName: string;
  /** Report what was saved, even if the recipient has since left. */
  state: RecordedGrantState;
  /** Identify the grant or revocation that last changed this row. */
  eventId: string;
  /** Preserve the recorded time whether the database returns text or a date. */
  eventTime: string | Date;
  /** Locate the change in the ordered event log. */
  position: number;
};

type RecipientRow = { grantee_kind: GrantRecipientKind };

const MODEL_GRANT_LIMIT = 100;
const modelResource = 'model';

/** Use the same grant updates for live access lists and a rebuild from saved records. */
function projection(name: string, suffix: string): Projection {
  const grants = `model_access_grants${suffix}`;
  const assistants = `model_access_assistants${suffix}`;

  /** Create the grant and assistant tables before applying any events. */
  async function create(db: Query) {
    await db.query(`CREATE TABLE IF NOT EXISTS ${grants} (
      silo TEXT NOT NULL, model_id TEXT NOT NULL, grantee_kind TEXT NOT NULL,
      grantee_id TEXT NOT NULL, state TEXT NOT NULL, event_id TEXT NOT NULL,
      event_time TIMESTAMPTZ NOT NULL, position BIGINT NOT NULL,
      PRIMARY KEY (silo, model_id, grantee_kind, grantee_id))`);
    await db.query(`CREATE TABLE IF NOT EXISTS ${assistants} (
      silo TEXT NOT NULL, assistant_id TEXT NOT NULL, name TEXT,
      kind TEXT NOT NULL, owner_id TEXT,
      PRIMARY KEY (silo, assistant_id))`);
  }

  /** Remove both tables when discarding this copy of the projection. */
  async function drop(db: Query) {
    await db.query(`DROP TABLE IF EXISTS ${grants}`);
    await db.query(`DROP TABLE IF EXISTS ${assistants}`);
  }

  /** Record assistant names and apply only validated grants on model resources. */
  async function apply(db: Query, event: EventEnvelope, position: number)
  {
    if (event.type === 'assistant.created') {
      const data = assistantCreatedDataSchema.parse(event.data);
      if (event.subject !== `assistant-${data.assistantId}`) {
        throw new Error('Assistant subject mismatch');
      }
      await db.query(`INSERT INTO ${assistants} VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (silo, assistant_id) DO UPDATE SET name = EXCLUDED.name,
          kind = EXCLUDED.kind, owner_id = EXCLUDED.owner_id`,
      [event.silo, data.assistantId, data.name ?? null, data.kind, data.ownerId ?? null]);
      return;
    }
    if (event.type !== GrantEventType.Given && event.type !== GrantEventType.Revoked)
      return;

    const issued = event.type === GrantEventType.Given;
    const grant = issued
      ? grantGivenDataSchema.parse(event.data)
      : grantRevokedDataSchema.parse(event.data);
    if (grant.resourceType !== modelResource)
      return;

    const { resourceId, granteeId } = grant;
    let kinds: GrantRecipientKind[];
    if (grant.granteeKind === undefined)
      kinds = await earlierRecipientKinds(db, grants, event.silo, resourceId, granteeId);
    else
      kinds = [grant.granteeKind];

    const state = issued ? GrantState.Granted : GrantState.Revoked;
    for (const granteeKind of kinds) {
      await db.query(`INSERT INTO ${grants} VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (silo, model_id, grantee_kind, grantee_id) DO UPDATE SET
          state = EXCLUDED.state, event_id = EXCLUDED.event_id,
          event_time = EXCLUDED.event_time, position = EXCLUDED.position`,
      [event.silo, resourceId, granteeKind, granteeId, state,
        event.id, event.time, position]);
    }
  }

  return { name, create, drop, apply };
}

/** Revoke every matching kind when an earlier record names only the recipient id. */
async function earlierRecipientKinds(
  db: Query, table: string, silo: string, modelId: string, granteeId: string,
)
{
  const result = await db.query<RecipientRow>(
    `SELECT grantee_kind FROM ${table}
      WHERE silo = $1 AND model_id = $2 AND grantee_id = $3`,
    [silo, modelId, granteeId]);
  /** Recover one saved recipient kind for an earlier revocation. */
  function kindForRow(row: RecipientRow)
  {
    return row.grantee_kind;
  }
  return result.rows.map(kindForRow);
}

/** Maintain the model access tables read by Server. */
export const modelAccess = projection('model-access', '');
/** Build separate tables for comparing replay results with live grants. */
export const replayModelAccess = projection('model-access-replay', '_replay');

const grantDisplayName = `CASE a.grantee_kind
        WHEN 'member' THEN COALESCE(m.display_name, a.grantee_id)
        WHEN 'team' THEN COALESCE(g.name, a.grantee_id)
        ELSE CASE WHEN x.kind = 'personal'
          THEN COALESCE(m_owner.display_name, x.owner_id, a.grantee_id) || ' personal assistant'
          ELSE COALESCE(x.name, a.grantee_id) END
      END`;

const grantNameJoins = `LEFT JOIN members m ON a.grantee_kind = 'member'
        AND m.silo = a.silo AND m.member_id = a.grantee_id
      LEFT JOIN groups g ON a.grantee_kind = 'team'
        AND g.silo = a.silo AND g.group_id = a.grantee_id
      LEFT JOIN model_access_assistants x ON a.grantee_kind = 'assistant'
        AND x.silo = a.silo AND x.assistant_id = a.grantee_id
      LEFT JOIN members m_owner ON x.kind = 'personal'
        AND m_owner.silo = x.silo AND m_owner.member_id = x.owner_id`;

/** Read the first page of saved grants and count every matching recipient. */
export async function readModelGrantRows(db: Query, silo: string, modelId: string) {
  const result = await db.query<ModelGrantState & { total: number }>(
    `SELECT a.grantee_kind AS "granteeKind", a.grantee_id AS "granteeId",
      COUNT(*) OVER()::int AS total,
      ${grantDisplayName} AS "displayName",
      a.state, a.event_id AS "eventId", a.event_time AS "eventTime", a.position
      FROM model_access_grants a
      ${grantNameJoins}
      WHERE a.silo = $1 AND a.model_id = $2
      ORDER BY a.grantee_kind, a.grantee_id LIMIT $3`, [silo, modelId, MODEL_GRANT_LIMIT]);
  /** Return the event time and position in a consistent form across database drivers. */
  function toPublicRow(row: ModelGrantState): ModelGrantState {
    return {
      granteeKind: row.granteeKind,
      granteeId: row.granteeId,
      displayName: row.displayName,
      state: row.state,
      eventId: row.eventId,
      eventTime: new Date(row.eventTime).toISOString(),
      position: Number(row.position),
    };
  }
  return {
    rows: result.rows.map(toPublicRow),
    total: result.rows[0]?.total ?? 0,
  };
}

/** Page through the selected kind of grant recipient in one silo. */
export async function readModelAccessCandidates(
  db: Query, silo: string, kind: GrantRecipientKind, after: string | undefined, limit: number,
)
{
  if (kind === GranteeKind.Member)
    return memberCandidates(db, silo, after, limit);
  if (kind === GranteeKind.Team)
    return teamCandidates(db, silo, after, limit);
  return assistantCandidates(db, silo, after, limit);
}

/** Offer members who are still part of the organisation. */
async function memberCandidates(db: Query, silo: string, after: string | undefined, limit: number) {
  const result = await db.query<{ id: string; displayName: string }>(
    `SELECT member_id AS id, COALESCE(display_name, member_id) AS "displayName"
      FROM members WHERE silo = $1 AND status = 'joined' AND member_id > $2
      ORDER BY member_id LIMIT $3`, [silo, after ?? '', limit + 1]);
  return result.rows;
}

// A spending page supplies its remaining deadline. A grant list omits the argument.
type CandidateReadOptions = [options?: Parameters<Query['query']>[2]];

/** List teams and joined member counts. Respect the spending page deadline when supplied. */
export async function teamCandidates(
  db: Query, silo: string, after: string | undefined, limit: number,
  ...options: CandidateReadOptions
)
{
  const result = await db.query<{ id: string; displayName: string; memberCount: number }>(
    `WITH selected_groups AS (
      SELECT group_id, name FROM groups WHERE silo = $1 AND group_id > $2
        ORDER BY group_id LIMIT $3
    )
    SELECT g.group_id AS id, g.name AS "displayName", COUNT(m.member_id)::int AS "memberCount"
      FROM selected_groups g LEFT JOIN group_members gm
        ON gm.silo = $1 AND gm.group_id = g.group_id
      LEFT JOIN members m ON m.silo = gm.silo AND m.member_id = gm.member_id
        AND m.status = 'joined'
      GROUP BY g.group_id, g.name ORDER BY g.group_id`,
    [silo, after ?? '', limit + 1], ...options);
  return result.rows;
}

/** List assistants by ID for access or spending. The caller checks which are eligible. */
export async function assistantCandidates(
  db: Query, silo: string, after: string | undefined, limit: number,
  ...options: CandidateReadOptions
)
{
  const result = await db.query<{ id: string; displayName: string }>(
    `SELECT a.assistant_id AS id,
        CASE WHEN a.kind = 'personal'
          THEN COALESCE(m.display_name, a.owner_id, a.assistant_id) || ' personal assistant'
          ELSE COALESCE(a.name, a.assistant_id) END AS "displayName"
      FROM model_access_assistants a LEFT JOIN members m
        ON a.kind = 'personal' AND m.silo = a.silo AND m.member_id = a.owner_id
      WHERE a.silo = $1 AND a.assistant_id > $2
      ORDER BY a.assistant_id LIMIT $3`, [silo, after ?? '', limit + 1], ...options);
  return result.rows;
}

/** Read only the latest indexed grant references, including revocations. */
export async function readToolGrantReferences(db: Query, silo: string, subject: string) {
  type Reference = Pick<ModelGrantState, 'granteeKind' | 'granteeId' | 'displayName' | 'eventId'> & {
    position: string;
    membershipStatus: string | null;
  };
  const result = await db.query<Reference>(`WITH selected_grants AS (
    SELECT silo, link_kind AS grantee_kind, link_id AS grantee_id, event_id, position
    FROM inventory_inputs WHERE silo = $1 AND subject = $2
      AND link_kind IN ('member', 'team', 'assistant')
    ORDER BY link_kind, link_id LIMIT 101
  ) SELECT a.grantee_kind AS "granteeKind", a.grantee_id AS "granteeId",
    a.event_id AS "eventId", a.position, ${grantDisplayName} AS "displayName",
    m.status AS "membershipStatus"
    FROM selected_grants a ${grantNameJoins}
    ORDER BY a.grantee_kind, a.grantee_id`, [silo, subject]);
  return result.rows;
}
