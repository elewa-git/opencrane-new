/** @file Tell a permission answer apart from a check that could not finish. */

/** Name the two ways a permission check can end. Only an answered check may allow anything. */
export const PermissionStatus = {
  /** The permission service answered. Read `allowed` for its decision. */
  Answered: 'ok',
  /** The service or the saved history could not be read, so nothing is allowed. */
  Unavailable: 'unavailable',
} as const;
