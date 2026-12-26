/** @file Supply independent company approval examples for the routine broker tests. */

/** Vary one signed field of the owner's approval while keeping the saved release fixed. */
export const ApprovalField = {
  /** Change the member who requested the call. */
  Owner: 'owner',
  /** Substitute a different private thread. */
  Thread: 'thread',
  /** Replace the reviewed tool catalogue. */
  Schema: 'schema',
  /** Authorise another account. */
  Account: 'account',
  /** Send the tool call to a different origin. */
  Destination: 'destination',
  /** Alter the digest of the submitted arguments. */
  Arguments: 'arguments',
  /** Change the company profile revision. */
  Profile: 'profile',
  /** Change the connection revision. */
  Connection: 'connection',
  /** Attribute spending to a different group. */
  Payer: 'payer',
  /** Use another budget allocation. */
  Root: 'root',
  /** Replay a decision from a different scheduled occurrence. */
  Occurrence: 'occurrence',
} as const;

/** Cover incomplete, refused and repeated uses of one approval request. */
export const ApprovalState = {
  /** Leave the request waiting for the owner. */
  Requested: 'requested',
  /** Record an explicit refusal by the owner. */
  Denied: 'denied',
  /** Save consent without recording its use. */
  Approved: 'approved',
  /** Record the use twice with distinct permit IDs. */
  UsedTwice: 'used_twice',
} as const;

/** None of these members can replace the owner who applied for the call. */
export const ApprovalActor = {
  /** Use an unrelated member. */
  Member: 'other-member',
  /** Try an administrator acting for the owner. */
  Admin: 'admin',
  /** Use the person who became responsible for later runs. */
  Successor: 'successor',
} as const;

/** Pick the tool whose permissions the broker must verify. */
export const CompanyTool = {
  /** Request the original read operation. */
  Read: 'read',
  /** Exercise the extra scope required to make changes. */
  Write: 'write',
} as const;

/** Distinguish an owner's approval from a policy that refuses the operation. */
export const CompanyToolMode = {
  /** Require the owner's recorded consent. */
  Ask: 'ask',
  /** Refuse even a previously approved operation. */
  Block: 'block',
} as const;
