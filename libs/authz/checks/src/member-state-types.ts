/**
 * @file List the events that set or remove a member's role.
 *
 * Access checks and ownership both use this list. An event missing here would leave them working
 * from an old role.
 */

/** Select these events when working out whether someone is a member and in which role. */
export const memberStateTypes = [
  'member.joined', 'silo.owner_bootstrapped', 'member.role_changed', 'member.removed',
  'member.ownership_confirmed',
];
