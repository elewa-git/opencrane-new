/**
 * @file Apply ownership changes and keep at least one owner.
 *
 * Owners change only through ownership events. An ordinary member event cannot add or remove one.
 */
import { legacyMemberRole } from "@opencrane/events-people-membership/records";
import {
  ownershipSeededSchema,
  ownershipTransferredSchema,
  ownershipSteppedDownSchema,
  ownershipConfirmedSchema,
} from "@opencrane/events-people-ownership";
import type { EventEnvelope } from "@opencrane/events-envelope/types";
import type { Query } from "@opencrane/projections/db";

import type { MemberTables } from './models/member-tables.model.ts';
import { field } from './member-event-field.logic.ts';

/**
 * Add or remove an owner and update their role in the member list. A transfer that awaits
 * confirmation changes nothing yet.
 */
export async function applyOwnership(tables: MemberTables, db: Query,
  event: EventEnvelope, position: number)
{
  const confirmation = event.type === 'member.ownership_confirmed';
  requireOwnershipSubject(event, confirmation);
  const current = await db.query<{ owners: string[] }>(
    `SELECT owners FROM ${tables.ownership} WHERE silo = $1`, [event.silo]);
  let owners = current.rows[0]?.owners;
  if (event.type === 'ownership.seeded') {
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
      role = 'owner';
    } else if (event.type === 'ownership.transferred') {
      const transfer = ownershipTransferredSchema.parse(event.data);
      if (transfer.awaitingConfirmation)
        return;
      if (!owners.includes(transfer.transferredBy)) {
        throw new Error('Owner required');
      }
      owners.push(memberId);
      role = 'owner';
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
      role = 'admin';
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
  if (owners?.includes(id) && event.type === 'member.role_changed'
    && (nextRole === 'member' || nextRole === 'admin')) {
    // Record the event without changing the owner's role or blocking later events.
    return true;
  }
  if (owners && (owners.includes(id) || nextRole === 'owner')) {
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
  event: EventEnvelope, memberId: string, owners: string[]) {
  ownershipConfirmedSchema.parse(event.data);
  if (event.subject !== `member-${memberId}`) throw new Error('Member subject mismatch');
  const member = await db.query<{ status: string }>(
    `SELECT status FROM ${tables.members} WHERE silo = $1 AND member_id = $2`,
    [event.silo, memberId]);
  if (member.rows[0]?.status !== 'joined') throw new Error('Active successor required');
  if (!owners.includes(memberId)) owners.push(memberId);
}
