/** @file Pin the membership records and replies that a Server client can observe. */

/** Keep stored examples independent of the registry that reads them. */
export const MemberRecord = {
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
  /** Reject fields outside the invitation contract. */
  InvalidRequest: 'invalid_request',
} as const;
