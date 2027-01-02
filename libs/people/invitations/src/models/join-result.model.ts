/** @file Describe the outcome of accepting an invitation. */
import type { InvitationJoinStatus } from '@opencrane/protocol-people-members';
import type { MemberRefusal } from '@opencrane/events-people-membership/records';

/** Name the refusals that concern the request itself, before any membership rule applies. */
export const JoinRefusal = {
  /** The person is not signed in. */
  NoSession: 'no_session',
  /** The sign-in belongs to a different installation. */
  WrongSilo: 'wrong_silo',
  /** The request reference was already used for something else. */
  CommandIdReused: 'command_id_reused',
  /** The submitted details are incomplete or malformed. */
  InvalidRequest: 'invalid_request',
  /** The request did not come from this installation's own pages. */
  WrongOrigin: 'wrong_origin',
  /** The saved membership history contradicts itself. */
  InvalidHistory: 'invalid_history',
} as const;

/** List the saved membership refusals that can also stop someone joining. */
type MembershipRefusal = typeof MemberRefusal.WrongIdentity
  | typeof MemberRefusal.UnknownInvitation
  | typeof MemberRefusal.ExpiredInvitation
  | typeof MemberRefusal.UnboundInvitation
  | typeof MemberRefusal.InvitationNotPending
  | typeof MemberRefusal.ConcurrentChange
  | typeof MemberRefusal.InviterAuthorityEnded
  | typeof MemberRefusal.OwnershipStreamRequired
  | typeof MemberRefusal.SignInAgain
  | typeof MemberRefusal.UnsupportedEmail
  | typeof MemberRefusal.AccessRemoved
  | typeof MemberRefusal.AlreadyMember;

/** Report whether the person joined, was refused or should try again. */
export type JoinResult =
  | {
    /** Tell a new membership from a repeat of the same request. */
    status: typeof InvitationJoinStatus.Joined | typeof InvitationJoinStatus.AlreadyJoined;
    /** Identify the member who joined. */
    memberId: string;
    /** Give the position of the saved join. */
    sequence: number;
  }
  | {
    /** Show that the person was not admitted. */
    status: typeof InvitationJoinStatus.Refused;
    /** Show whether the refusal was saved for administrators. */
    recorded?: boolean;
    /** Explain the refusal to the person joining. */
    reason: typeof JoinRefusal[keyof typeof JoinRefusal] | MembershipRefusal;
  }
  | {
    /** Show that the check could not finish. The person can try again. */
    status: typeof InvitationJoinStatus.Unavailable;
  };
