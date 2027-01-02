/** @file Pin the membership records and replies that a Server client can observe. */

/** Keep stored examples independent of the registry that reads them. */
export const MemberRecord = {
  /** Establish the first owner before anyone can issue invitations. */
  Bootstrapped: 'silo.owner_bootstrapped',
  /** Save the initial owners who may administer the organisation. */
  Seeded: 'ownership.seeded',
  /** Revoke an owner’s authority when they step down. */
  SteppedDown: 'ownership.stepped_down',
  /** Record a denied request without recording the submitted personal details. */
  Refused: 'member.command_refused',
  /** Offer access to a verified account without treating it as joined. */
  Invited: 'member.invited',
  /** Add an existing member to a local team. */
  GroupMemberAdded: 'team.member_added',
  /** Grant membership to the person who accepted the invitation. */
  Joined: 'member.joined',
  /** End access before a pending request can finish. */
  Removed: 'member.removed',
  /** Apply the recorded change to an existing member’s authority. */
  RoleChanged: 'member.role_changed',
  /** Create a group with the name stored in the team stream. */
  GroupCreated: 'team.created',
} as const;

/** Compare the response with the published values, even when a production constant changes. */
export const MemberReply = {
  /** Confirm a retry without writing a second join. */
  Retried: 'already_joined',
  /** Show a pending invitation until the member projection applies the join. */
  Invited: 'invited',
  /** Ask the new member to wait while the permission service applies the saved role. */
  AccessApplying: 'access_applying',
  /** Return evidence of an earlier change. */
  Recorded: 'recorded',
  /** Confirm the invitation now belongs to the signed-in account. */
  Joined: 'joined',
  /** The requested command has no visible result. */
  NotFound: 'not_found',
  /** Confirm a new event was written. */
  Appended: 'appended',
  /** Report the active record to an authorised reader. */
  Current: 'current',
  /** Deny a request without exposing member details. */
  Refused: 'refused',
  /** Report a missing check without claiming the caller lacks access. */
  Unavailable: 'unavailable',
} as const;

/** Explain why the HTTP request ended before the server could process it. */
export const MemberRefusal = {
  /** The caller tried to accept at or after the expiry time. */
  Expired: 'expired_invitation',
  /** The invitation can no longer be accepted. */
  NotPending: 'invitation_not_pending',
  /** The inviter lost permission before the account joined. */
  InviterEnded: 'inviter_authority_ended',
  /** The request does not have a valid session. */
  NoSession: 'no_session',
  /** An invitation cannot grant ownership of the organisation. */
  OwnershipRequired: 'ownership_stream_required',
  /** A fresh session must prove the invited account. */
  SignInAgain: 'sign_in_again',
  /** A legacy invitation lacks a required binding or expiry. */
  Unbound: 'unbound_invitation',
  /** The supplied address cannot be compared safely. */
  UnsupportedEmail: 'unsupported_email',
  /** The request came from an untrusted browser origin. */
  WrongOrigin: 'wrong_origin',
  /** The invitation or caller belongs to a different silo. */
  WrongSilo: 'wrong_silo',
  /** Withhold an operation the caller cannot request. */
  AccessRefused: 'access_refused',
  /** The same identifier was sent with a different request. */
  Reused: 'command_id_reused',
  /** The supplied invitation is no longer the one on record. */
  UnknownInvitation: 'unknown_invitation',
  /** The reviewed version changed before the request could be saved. */
  Concurrent: 'concurrent_change',
  /** The supplied identity conflicts with a saved membership. */
  Identity: 'identity_mismatch',
  /** Access ended before this request. */
  Removed: 'access_removed',
  /** The account on the session cannot accept this invitation. */
  WrongIdentity: 'wrong_identity',
  /** The saved events cannot establish a safe result. */
  History: 'invalid_history',
  /** This person has already joined the organisation. */
  AlreadyMember: 'already_member',
  /** Reject fields outside the invitation contract. */
  InvalidRequest: 'invalid_request',
} as const;
