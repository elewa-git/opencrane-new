/** @file Decide from saved events whether a sign-in account belongs to a member. */
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  legacyMemberRole, MemberEvent, noMembership,
} from '@opencrane/events-people-membership/records';

const identityFields = z.object({ issuer: z.string(), sub: z.string() });
/** Read the account and expiry from any member event. Older events can lack all of them. */
export const fields = z.object({
  identity: identityFields.optional(),
  invitedIdentity: identityFields.optional(),
  expiresAt: z.optional(z.string()),
});

/** Identify a sign-in account by its provider and the provider's own id for the person. */
export type MemberAccount = z.infer<typeof identityFields>;

/** Match the issuer and subject that together identify a sign-in account. */
export function sameAccount(identity: MemberAccount, account: MemberAccount) {
  return identity.issuer === account.issuer && identity.sub === account.sub;
}

/** Name what the saved events say about one person's membership. */
export const MembershipState = {
  /** Nobody has invited this person, or the invitation has expired. */
  None: 'none',
  /** The person is a member now. */
  Joined: 'joined',
  /** An invitation is still open. */
  Pending: 'pending',
  /** The person was a member and has been removed. */
  Removed: 'removed',
} as const;

/** Check whether one membership history belongs to this account or contains a conflict. */
export function admission(rows: StoredEvent[], account: MemberAccount, now: Date)
{
  let bound = false;
  let conflicting = false;
  let role: string | undefined;
  let pending = false;
  for (const row of rows) {
    const data = fields.parse(row.event.data);
    const identity = data.invitedIdentity ?? data.identity;
    if (identity) {
      if (sameAccount(identity, account)) {
        bound = true;
      } else {
        conflicting = true;
      }
    }
    const nextRole = legacyMemberRole(row.event);
    if (nextRole !== undefined) {
      role = nextRole;
      pending = false;
    }
    if (row.event.type === MemberEvent.Invited && role === undefined) {
      pending = Boolean(data.expiresAt && Date.parse(data.expiresAt) > now.getTime());
    }
  }
  let membership: typeof MembershipState[keyof typeof MembershipState] = MembershipState.None;
  if (role === noMembership) {
    membership = MembershipState.Removed;
  } else if (role) {
    membership = MembershipState.Joined;
  } else if (pending) {
    membership = MembershipState.Pending;
  }
  return { membership, bound, conflicting };
}

/** Return the last recorded position, using zero before the first event. */
export function memberSequence(rows: StoredEvent[])
{
  return rows.at(-1)?.sequence ?? 0;
}
