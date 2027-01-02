/** @file Share the member feed version and message names between Server and the socket checks. */

/** Name the messages that a directory reader can send or receive on one connection. */
export const MemberFeed = {
  /** Include the version on every reply so clients can reject an incompatible format. */
  Version: 1,
  /** Route directory updates separately from conversation messages. */
  Topic: 'members',
  /** Request changes since the last position the reader applied. */
  Subscribe: 'subscribe',
  /** Send the complete member row at one position. */
  Changed: 'member',
  /** Confirm that the initial batch of changes has reached the reader. */
  Ready: 'ready',
  /** Ask the reader to reconnect after a repair or an interruption in delivery. */
  Resync: 'resync',
  /** Stop sending directory updates when the reader lacks access. */
  Refused: 'refused',
} as const;
