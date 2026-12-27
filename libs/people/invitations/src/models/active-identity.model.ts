/** @file Describe the result of looking up which member a sign-in account belongs to. */

/** Name the one active member that uses this account. */
export type ActiveIdentity = {
  /** Show that exactly one active member was found. */
  status: 'active';
  /** Identify that member. */
  memberId: string;
  /**
   * Give the last member event covered by the lookup. A later write can require that it is
   * unchanged.
   */
  memberSequence: number;
  /** Give the position that the members table had reached. */
  projectedSequence: number;
  /** Show whether the members table already lists this person as joined. */
  projectedJoined: boolean;
};

/** Return the active member, or explain why no single member can be named. */
export type IdentityResult = ActiveIdentity | {
  /** Report no member, several members, or too many unapplied events to check. */
  status: 'none' | 'ambiguous' | 'backlog';
  /** Give the last member event covered by the lookup. */
  memberSequence: number;
};
