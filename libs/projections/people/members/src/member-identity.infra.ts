/**
 * @file Link a member to the sign-in account that may act as them.
 *
 * Sign-in finds a member through this link. When someone joins, the link
 * must match the person who recorded the event.
 */
import {
  memberInvitedDataSchema,
  memberJoinedDataSchema,
  siloOwnerBootstrappedDataSchema,
} from "@opencrane/events-people-membership";
import type { EventEnvelope } from "@opencrane/events-envelope/types";
import type { Query } from "@opencrane/projections/db";
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { PrincipalKind } from '@opencrane/events-envelope';

import type { MemberTables } from './models/member-tables.model.ts';

/** Save, replace or clear the sign-in account that a member event names. */
export async function applyIdentity(
  tables: MemberTables,
  db: Query,
  event: EventEnvelope,
  data: EventEnvelope['data'],
  id: string,
): Promise<void>
{
  if (event.type === MemberEvent.OwnerBootstrapped) {
    const owner = siloOwnerBootstrappedDataSchema.parse(data);
    if (event.principal?.kind !== PrincipalKind.Human || event.principal.id !== owner.identity.sub) {
      throw new Error('Bootstrap identity mismatch');
    }
    await db.query(`INSERT INTO ${tables.identities} VALUES ($1, $2, $3, $4, $5)`,
      [event.silo, id, owner.identity.issuer, owner.identity.sub, event.id]);
  }
  if (event.type === MemberEvent.Invited) {
    const invitation = memberInvitedDataSchema.parse(data);
    await db.query(
      `DELETE FROM ${tables.identities} WHERE silo = $1 AND member_id = $2`,
      [event.silo, id],
    );
    if (invitation.invitedIdentity) {
      await db.query(
        `INSERT INTO ${tables.identities} VALUES ($1, $2, $3, $4, $5)`,
        [event.silo, id, invitation.invitedIdentity.issuer,
          invitation.invitedIdentity.sub, invitation.invitationId],
      );
    }
  }
  if (event.type === MemberEvent.Joined) {
    await applyJoinedIdentity(tables, db, event, data, id);
  }
}

/** Confirm the account of the person who joined and clear any link from another invitation. */
async function applyJoinedIdentity(tables: MemberTables, db: Query, event: EventEnvelope,
  data: EventEnvelope['data'], id: string): Promise<void>
{
  const joined = memberJoinedDataSchema.parse(data);
  await db.query(
    `DELETE FROM ${tables.identities} WHERE silo = $1 AND member_id = $2
    AND (invitation_id IS DISTINCT FROM $3 OR sub IS DISTINCT FROM $4)`,
    [event.silo, id, joined.invitationId ?? null, event.principal?.id ?? null],
  );
  if (joined.identity) {
    if (event.principal?.kind !== PrincipalKind.Human || event.principal.id !== joined.identity.sub) {
      throw new Error('Join identity mismatch');
    }
    await db.query(`INSERT INTO ${tables.identities} VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (silo, member_id) DO UPDATE
      SET issuer = $3, sub = $4, invitation_id = $5`,
      [event.silo, id, joined.identity.issuer, joined.identity.sub,
        joined.invitationId ?? null]);
  }
}
