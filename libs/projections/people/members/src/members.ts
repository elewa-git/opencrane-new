/**
 * @file Keep the current list of members, including people who were invited or removed.
 *
 * Workers run this projection, and sign-in and the People pages read its tables. The same rules
 * fill a second set of tables during a rebuild.
 */
import { getEventDefinition } from "@opencrane/events/event-lookup";
import type { EventEnvelope } from "@opencrane/events-envelope/types";
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { memberStateSchema } from '@opencrane/protocol-people-updates';
import type { Query } from "@opencrane/projections/db";
import type { Projection } from "@opencrane/projections/models/projection";

import { applyInventoryInput, createInventoryInputs } from './inventory-index.infra.ts';
import type { MemberTables } from './models/member-tables.model.ts';
import { applyOwnership, refuseOwnerEdit } from './member-ownership.infra.ts';
import { field } from './member-event-field.logic.ts';
import { applyIdentity } from './member-identity.infra.ts';

/** Name the tables that people’s requests read. */
const live = {
  members: "members",
  identities: "member_identities",
  changes: "member_changes",
  ownership: "silo_ownership",
  inventory: "inventory_inputs",
} satisfies MemberTables;

/** Name the tables that a rebuild fills while the live ones stay in use. */
export const replayMemberTables = {
  members: "members_replay",
  identities: "member_identities_replay",
  changes: "member_changes_replay",
  ownership: "silo_ownership_replay",
  inventory: "inventory_inputs_replay",
} satisfies MemberTables;

/** Save the same states that the member feed accepts. */
const membership = memberStateSchema.shape.status.enum;

/** Update member rows only for changes to their identity, role or membership. */
const membershipEvents = new Set<string>([
  MemberEvent.Invited, MemberEvent.Joined, MemberEvent.OwnerBootstrapped,
  MemberEvent.Removed, MemberEvent.RoleChanged,
]);

/** Apply a member event, add it to the list of changes and wake readers after the commit. */
async function applyMember(
  tables: MemberTables,
  db: Query,
  event: EventEnvelope,
  position: number,
): Promise<void>
{
  if (event.type.startsWith('ownership.') || event.type === OwnershipEventType.Confirmed) {
    await applyOwnership(tables, db, event, position);
    return;
  }
  if (!membershipEvents.has(event.type)) {
    return;
  }
  const definition = getEventDefinition(event.type);
  if (!definition) {
    throw new Error("Missing member field");
  }
  const data = definition.dataSchema.parse(event.data);
  const id = field(data, "memberId");
  if (event.subject !== `member-${id}`) {
    throw new Error("Member subject mismatch");
  }
  if (event.type === MemberEvent.Invited) {
    // Reinviting an active member grants nothing and must preserve their identity and role.
    const current = await db.query<{ status: string }>(
      `SELECT status FROM ${tables.members} WHERE silo = $1 AND member_id = $2`,
      [event.silo, id]);
    if (current.rows[0]?.status === membership.joined) {
      return;
    }
  } else {
    const noEffect = await refuseOwnerEdit(tables, db, event, id);
    if (noEffect) {
      return;
    }
  }
  await applyIdentity(tables, db, event, data, id);
  if (event.type === MemberEvent.Removed) {
    await db.query(
      `UPDATE ${tables.members} SET status = $3 WHERE silo = $1 AND member_id = $2`,
      [event.silo, id, membership.removed],
    );
  } else if (event.type === MemberEvent.RoleChanged) {
    await db.query(
      `UPDATE ${tables.members} SET role = $3 WHERE silo = $1 AND member_id = $2`,
      [event.silo, id, field(data, "newRole")],
    );
  } else {
    const joined = event.type === MemberEvent.Joined || event.type === MemberEvent.OwnerBootstrapped;
    await db.query(
      `INSERT INTO ${tables.members} VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (silo, member_id) DO UPDATE SET email = $3, display_name = $4, role = $5, status = $6`,
      [
        event.silo,
        id,
        field(data, "email"),
        joined ? field(data, "displayName") : null,
        field(data, "role"),
        joined ? membership.joined : membership.invited,
      ],
    );
  }
  await db.query(
    `INSERT INTO ${tables.changes}
      SELECT silo, $3, jsonb_build_object('memberId', member_id, 'email', email,
        'displayName', display_name, 'role', role, 'status', status)
      FROM ${tables.members} WHERE silo = $1 AND member_id = $2`,
    [event.silo, id, position],
  );
  // PostgreSQL delivers this only after the row and checkpoint commit.
  await db.query("SELECT pg_notify('members_changed', $1)", [event.silo]);
}

/** Use the same rules for the live tables and those filled during a rebuild. */
function memberProjection(name: string, tables: MemberTables): Projection {
  return {
    name,
    /** Create the member tables and the index used by departure reviews. */
    async create(db) {
      await createInventoryInputs(db, tables.inventory);
      await db.query(`CREATE TABLE IF NOT EXISTS ${tables.ownership} (
        silo TEXT PRIMARY KEY, owners JSONB NOT NULL)`);
      await db.query(`CREATE TABLE IF NOT EXISTS ${tables.members} (
        silo TEXT NOT NULL, member_id TEXT NOT NULL, email TEXT NOT NULL,
        display_name TEXT, role TEXT NOT NULL, status TEXT NOT NULL,
        PRIMARY KEY (silo, member_id))`);
      await db.query(`CREATE TABLE IF NOT EXISTS ${tables.identities} (
        silo TEXT NOT NULL, member_id TEXT NOT NULL, issuer TEXT NOT NULL,
        sub TEXT NOT NULL, invitation_id TEXT NOT NULL, PRIMARY KEY (silo, member_id))`);
      await db.query(`CREATE TABLE IF NOT EXISTS ${tables.changes} (
        silo TEXT NOT NULL, position BIGINT NOT NULL, member JSONB NOT NULL,
        PRIMARY KEY (silo, position))`);
    },
    /** Remove every member table so that a rebuild can start again. */
    async drop(db) {
      await db.query(`DROP TABLE IF EXISTS ${tables.inventory}_backfill`);
      await db.query(`DROP TABLE IF EXISTS ${tables.inventory}`);
      await db.query(`DROP TABLE IF EXISTS ${tables.ownership}`);
      await db.query(`DROP TABLE IF EXISTS ${tables.changes}`);
      await db.query(`DROP TABLE IF EXISTS ${tables.identities}`);
      await db.query(`DROP TABLE IF EXISTS ${tables.members}`);
    },
    /** Allow departure reviews once the whole history has been indexed. */
    async completeRebuild(db) {
      // Mark the index complete only after the runner has read every event from the start.
      await db.query(`UPDATE ${tables.inventory}_backfill SET completed = true WHERE version = 1`);
    },
    /** Index every event for departure reviews, then apply those about members. */
    async apply(db, event, position) {
      await applyInventoryInput(db, tables.inventory, event, position);
      await applyMember(tables, db, event, position);
    },
  };
}

/** Invitations grant no authority. Removed rows are retained for display. */
export const members = memberProjection("members", live);

/** Fill the separate tables during a rebuild. */
export const replayMembers = memberProjection(
  "members-replay",
  replayMemberTables,
);
