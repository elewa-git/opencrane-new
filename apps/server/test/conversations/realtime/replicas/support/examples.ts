/** @file Keep the expected member update frames independent of the Server protocol. */

/** Name the updates and membership changes a browser can observe or miss on reconnect. */
export const MemberExample = {
  /** Subscribe to all member changes in the selected organisation. */
  Topic: 'members',
  /** Deliver one invitation or membership update. */
  Record: 'member',
  /** Restart from zero after a rebuild of the member list. */
  Reset: 'resync',
  /** Invite a person before they have a display name. */
  Invited: 'invited',
  /** Let an accepted member read the directory. */
  Joined: 'joined',
  /** Withdraw access even when the member list is behind. */
  Removed: 'member.removed',
  /** Record an unrelated chat change between directory updates. */
  Chat: 'agent_session',
  /** Refuse an invalid session cookie. */
  Unauthenticated: 'Unauthorized',
  /** Refuse access from an unauthorised browser. */
  Forbidden: 'Forbidden',
} as const;
