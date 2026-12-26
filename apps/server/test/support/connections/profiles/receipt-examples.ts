/** @file Define independent wire examples for private profile and selection receipts. */

/** A new bearer profile holds the supplied key until an identity check confirms its account. */
export const unverifiedIdentity = 'unverified';

/** Locate profile changes independently of the production readers. */
export const ProfileEvent = {
  /** Save one personal account. */
  Created: 'connection.created',
  /** Save a choice or clear it. */
  Selected: 'connection.selected',
  /** Report a refresh instead of a creation. */
  Refreshed: 'connection.refreshed',
  /** End the change before the recorded deadline. */
  Closed: 'connection.operation_closed',
} as const;

/** Exercise removal while Server reads the receipt history. */
export const HistoryCase = {
  /** Return the history after removing the member. */
  Present: 'successful',
  /** Revoke membership before a read fails. */
  Removed: 'failed',
  /** Fail the read while the member still has access. */
  Failed: 'failure',
} as const;

/** Vary a single recorded field or the order of the changes. */
export const BadRecord = {
  /** Change the originating service. */
  Source: 'source',
  /** Attribute the change to another member. */
  Principal: 'principal',
  /** Attribute a member’s change to a service. */
  WrongPrincipal: 'principalKind',
  /** Substitute a different event type. */
  WrongEvent: 'type',
  /** Change the operation digest. */
  Hash: 'hash',
  /** Substitute an unrelated event id. */
  Id: 'id',
  /** Change the original command reference. */
  Reference: 'reference',
  /** Put the record in another stream. */
  Subject: 'subject',
  /** Save an invalid timestamp. */
  Time: 'time',
  /** Replace the owner in the saved data. */
  Owner: 'owner',
  /** Change the selected service. */
  Server: 'server',
  /** Change the selected account. */
  Profile: 'profile',
  /** Point to another operation. */
  Activation: 'activation',
  /** Use invalid activation or revision fields. */
  Malformed: 'malformed',
  /** Omit the revision from an older selection. */
  Legacy: 'legacy',
  /** Inject an additional private field. */
  Extra: 'extra',
  /** Leave a profile on a command to clear the selection. */
  Clear: 'clearProfile',
  /** Use the wrong previous position. */
  Sequence: 'expectedSequence',
  /** Change the member who saved the credential. */
  ChangedBy: 'changedBy',
  /** Refer to a different generation of the key. */
  Generation: 'generation',
  /** Set the saved position to zero. */
  Position: 'position',
  /** Repeat the same record at the same position. */
  Duplicate: 'duplicate',
  /** Append a different version of the same operation. */
  Conflict: 'conflicting',
  /** Close the credential operation before it succeeds. */
  Closed: 'closed',
  /** Record both a change and a conflicting closure. */
  ClosureConflict: 'closureConflict',
  /** Record a different activation for the same change. */
  ActivationConflict: 'activationConflict',
  /** Use a valid selection that belongs to another member. */
  ForeignMember: 'foreignMember',
  /** Use a valid selection for another service. */
  ForeignServer: 'foreignServer',
  /** Insert another change before the original selection. */
  Preceding: 'preceding',
} as const;

/** Select the published account connection. */
export const installedConnection = 'installed';

/** Stop an operation whose write deadline elapsed. */
export const closedAfterDeadline = 'append_deadline_passed';

/** Identify the revocation whose fields are under test. */
export const revokedChange = 'revoked';

/** Keep the test catalogue available for review. */
export const reviewWindowMs = 300_000;

/** Allow time to start the local database and event services. */
export const startupMs = 120_000;

/** Bound the final membership check. */
export const accessWindowMs = 2_000;

/** Allow the account history to be read before checking membership. */
export const historyWindowMs = 10_000;

/** Make history take longer than the short membership check. */
export const slowHistoryMs = 2_100;

/** Distinguish the signed administrator from the role recorded with the membership. */
export const administratorId = 'admin';
