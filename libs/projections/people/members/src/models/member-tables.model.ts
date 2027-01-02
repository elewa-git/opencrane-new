/** @file Name the set of tables that one copy of the member list uses. */

/** Keep the live tables and the rebuild tables in the same shape. */
export interface MemberTables {
  /** Hold each person’s name, role and status. */
  members: string;
  /** Link members to their sign-in accounts. */
  identities: string;
  /** Keep each visible change so that open pages can catch up. */
  changes: string;
  /** List the current owners. */
  ownership: string;
  /** Link histories to the people, teams and assistants they mention. */
  inventory: string;
}
