/** @file Compare an invitation request with the events already saved for that member. */
import { legacyMemberRole, MemberEvent } from '@opencrane/events-people-membership/records';
import { memberInvitedDataSchema } from '@opencrane/events-people-membership';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { PrincipalKind } from '@opencrane/events-envelope';

import type { Input } from './models/invitation-input.model.ts';

/**
 * Refuse an invitation that no longer fits the member's history. The message is the reason code.
 */
export class InvitationConflict extends Error {}

/** Return the original invitation and expiry when a request is repeated. */
export function receipt(row: StoredEvent)
{
  const data = memberInvitedDataSchema.parse(row.event.data);
  return {
    status: AppendStatus.Appended,
    memberId: data.memberId,
    invitationId: data.invitationId,
    sequence: row.sequence,
    createdAt: row.event.time,
    expiresAt: data.expiresAt,
  };
}

/** Distinguish a retry from a different invitation using the same command ID. */
export function previous(rows: StoredEvent[], input: Input, actor: string)
{
  /** Identify a saved change for this command. */
  function matches(row: StoredEvent)
  {
    return row.event.commandId === input.commandId;
  }
  const index = rows.findIndex(matches);
  const row = rows[index];
  if (!row) {
    return undefined;
  }
  if (row.event.type !== MemberEvent.Invited) {
    throw new InvitationConflict('command_id_reused');
  }
  const data = memberInvitedDataSchema.parse(row.event.data);
  if (row.event.principal?.kind !== PrincipalKind.Human
    || row.event.principal.id !== actor || data.email !== input.email
    || data.role !== input.role || data.personalAssistant !== input.personalAssistant
    || (rows[index - 1]?.sequence ?? 0) !== input.expectedSequence) {
    throw new InvitationConflict('command_id_reused');
  }
  return receipt(row);
}

/** Allow a renewal only for the same pending email invitation. */
export function checkHistory(rows: StoredEvent[], input: Input)
{
  for (const row of rows) {
    if (row.event.type === MemberEvent.Removed) {
      throw new InvitationConflict('access_removed');
    }
    if (legacyMemberRole(row.event)) {
      throw new InvitationConflict('already_member');
    }
    const data = memberInvitedDataSchema.parse(row.event.data);
    if (row.event.type !== MemberEvent.Invited || data.memberId !== input.memberId
      || data.email !== input.email || data.invitedIdentity) {
      throw new InvitationConflict('identity_mismatch');
    }
  }
}
