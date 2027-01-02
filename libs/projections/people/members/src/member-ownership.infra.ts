/**
 * @file Apply ownership changes and keep at least one owner.
 *
 * Owners change only through ownership events. An ordinary member event cannot add or remove one.
 */
import { legacyMemberRole, MemberEvent } from '@opencrane/events-people-membership/records';
import {
  ownershipSeededSchema,
  ownershipTransferredSchema,
  ownershipSteppedDownSchema,
  ownershipConfirmedSchema,
  OwnershipEventType,
} from '@opencrane/events-people-ownership';
import type { EventEnvelope } from "@opencrane/events-envelope/types";
import { memberStateSchema } from '@opencrane/protocol-people-updates';
import type { Query } from "@opencrane/projections/db";
import { MembershipStream, MemberRole } from '@opencrane/events-people-membership';

import type { MemberTables } from './models/member-tables.model.ts';
import { field } from './member-event-field.logic.ts';

/**
 * Add or remove an owner and update their role in the member list. A transfer that awaits
 * confirmation changes nothing yet.
 */
export async function applyOwnership(tables: MemberTables, db: Query,
  event: EventEnvelope, position: number)
{
  const confirmation = event.type === OwnershipEventType.Confirmed;
  requireOwnershipSubject(event, confirmation);
  const current = await db.query<{ owners: string[] }>(
    `SELECT owners FROM ${tables.ownership} WHERE silo = $1`, [event.silo]);
  let owners = current.rows[0]?.owners;
  if (event.type === OwnershipEventType.Seeded) {
    if (owners) {
      throw new Error('Ownership already seeded');
    }
    owners = ownershipSeededSchema.parse(event.data).ownerIds;
  } else {
    if (!owners) {
      throw new Error('Ownership migration required');
    }
    const memberId = field(event.data, 'memberId');
    let role: string;
    if (confirmation) {
      await confirmProjectedOwner(tables, db, event, memberId, owners);
      role = MemberRole.Owner;
    } else if (event.type === OwnershipEventType.Transferred) {
      const transfer = ownershipTransferredSchema.parse(event.data);
      if (transfer.awaitingConfirmation)
        return;
      if (!owners.includes(transfer.transferredBy)) {
        throw new Error('Owner required');
      }
      owners.push(memberId);
      role = MemberRole.Owner;
    } else {
      ownershipSteppedDownSchema.parse(event.data);
      if (!owners.includes(memberId) || owners.length < 2) {
        throw new Error('At least one owner must remain');
      }
      const remaining: string[] = [];
      for (const ownerId of owners) {
        if (ownerId !== memberId) {
          remaining.push(ownerId);
        }
      }
      owners = remaining;
      role = MemberRole.Admin;
    }
    await db.query(`UPDATE ${tables.members} SET role = $3 WHERE silo = $1 AND member_id = $2`,
      [event.silo, memberId, role]);
    await db.query(`INSERT INTO ${tables.changes}
      SELECT silo, $3, jsonb_build_object('memberId', member_id, 'email', email,
        'displayName', display_name, 'role', role, 'status', status)
      FROM ${tables.members} WHERE silo = $1 AND member_id = $2`,
      [event.silo, memberId, position]);
    await db.query("SELECT pg_notify('members_changed', $1)", [event.silo]);
  }
  await db.query(`INSERT INTO ${tables.ownership} VALUES ($1, $2)
    ON CONFLICT (silo) DO UPDATE SET owners = $2`, [event.silo, JSON.stringify(owners)]);
}

/**
 * Stop an ordinary member event from changing an owner. Return true for a role change that must be
 * recorded without effect.
 */
export async function refuseOwnerEdit(tables: MemberTables, db: Query,
  event: EventEnvelope, id: string)
{
  const ownership = await db.query<{ owners: string[] }>(
    `SELECT owners FROM ${tables.ownership} WHERE silo = $1`, [event.silo]);
  const owners = ownership.rows[0]?.owners;
  const nextRole = legacyMemberRole(event);
  if (owners?.includes(id) && event.type === MemberEvent.RoleChanged
    && (nextRole === MemberRole.Member || nextRole === MemberRole.Admin)) {
    // Record the event without changing the owner's role or blocking later events.
    return true;
  }
  if (owners && (owners.includes(id) || nextRole === MemberRole.Owner)) {
    throw new Error('Owner changes require the ownership stream');
  }
  return false;
}

/** Refuse an ownership change saved outside the installation’s ownership stream. */
function requireOwnershipSubject(event: EventEnvelope, confirmation: boolean) {
  if (!confirmation && event.subject !== `ownership-${event.silo}`) {
    throw new Error('Ownership subject mismatch');
  }
}

/** Make the person an owner after they confirm, provided they are still an active member. */
async function confirmProjectedOwner(tables: MemberTables, db: Query,
  event: EventEnvelope, memberId: string, owners: string[])
{
  ownershipConfirmedSchema.parse(event.data);
  if (event.subject !== `${MembershipStream.Member}-${memberId}`)
    throw new Error('Member subject mismatch');
  const member = await db.query<{ status: string }>(
    `SELECT status FROM ${tables.members} WHERE silo = $1 AND member_id = $2`,
    [event.silo, memberId]);
  if (member.rows[0]?.status !== memberStateSchema.shape.status.enum.joined)
    throw new Error('Active successor required');
  if (!owners.includes(memberId))
    owners.push(memberId);
}
