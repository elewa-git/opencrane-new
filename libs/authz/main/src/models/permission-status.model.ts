/** @file Tell a permission answer apart from a check that could not finish. */

/** Name the two ways a permission check can end. Only an answered check may allow anything. */
export const PermissionStatus = {
  /** The permission service answered. Read `allowed` for its decision. */
  Answered: 'ok',
  /** The service or the saved history could not be read, so nothing is allowed. */
  Unavailable: 'unavailable',
} as const;

/** Explain why a check could not confirm access before a write or turn. */
export const AuthorityFailure = {
  /** A record that decides access changed during the check. */
  Changed: 'Authority changed',
  /** The permission service confirmed the caller lacks access. */
  Refused: 'Current authority refused',
  /** The permission service could not confirm the caller's access. */
  Unavailable: 'Current authority unavailable',
} as const;
