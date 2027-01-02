/**
 * @file Tell callers why a member's account choice could not be read or saved.
 *
 * Server turns these into replies, so their messages never contain account details.
 */

/** The request is malformed. Repeating it unchanged will fail again. */
export class SelectionInputInvalid extends Error {}

/**
 * The saved choice, account or server changed, or the change reference was already used.
 * The member must look at the current choice before trying again.
 */
export class SelectionConflict extends Error {}
