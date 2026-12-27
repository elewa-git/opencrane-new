/** @file Name the rights requested for a collection and identify permission service outages. */

/** Distinguish an unavailable permission service from a denied request. */
export const permissionUnavailable = 'unavailable';

/** Choose which rights to check for this operation on a saved collection. */
export const ScopePurpose = {
  /** Read a collection without requesting permission to write to it. */
  Read: 'read',
  /** Describe the available rights, including whether the member may forget a fact. */
  DescribeRights: 'describe_rights',
  /** Check whether a member may write a note without asking to read existing notes. */
  Write: 'write',
} as const;
