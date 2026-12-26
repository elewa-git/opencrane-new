/** @file Identify the saved catalogue and membership changes that initial delivery must detect. */

/** Keep the expected catalogue changes and private delivery results independent of production. */
export const InitialExample = {
  /** Use the reviewed installation of Memory. */
  Hosted: 'hosted',
  /** Remove the configured directory from the turn. */
  Missing: 'missing',
  /** Replace the content of a saved selection. */
  ReplacementText: 'Replacement',
  /** Identify the conversation’s event stream. */
  Conversation: 'conversation-conversation',
  /** Check the current member’s event stream. */
  Member: 'member-alice',
  /** Withdraw a permission during the key check. */
  Access: 'access',
  /** Change the permissions of the private directory. */
  Keys: 'keys',
  /** Exercise the check for directory ownership. */
  Ownership: 'ownership-test',
  /** Replace the original private directory. */
  Directory: 'directory',
  /** End the saved grant to the active assistant. */
  Withdrawn: 'withdrawn',
  /** Close the user’s conversation. */
  Closed: 'closed',
  /** Let a fact or catalogue reach its expiry. */
  Expired: 'expired',
  /** Withhold credentials without disclosing any private text. */
  ContextUnavailable: 'memory_context_unavailable',
  /** Resolve a membership change while delivery is pending. */
  Membership: 'membership',
  /** Return an unsuccessful acknowledgement. */
  Error: 'error',
  /** Lose the response before the requester receives it. */
  Lost: 'lost',
  /** Start the first turn on a new conversation. */
  Question: 'New question',
  /** Finish the previous turn. */
  Complete: 'completed',
  /** Acknowledge the Computer’s start report. */
  Started: 'started',
  /** Identify the missing preparation in the test. */
  NoPreparation: 'Memory was not prepared',
  /** Review the original catalogue again. */
  Unchanged: 'unchanged',
  /** Withdraw Recall from the advertised catalogue. */
  ToolRemoved: 'tool removed',
  /** Fail to obtain a fresh catalogue. */
  Failed: 'failed',
  /** Restore the catalogue after a failed check. */
  Recovered: 'failed then renewed',
  /** Return a different digest at the last check. */
  WrongDigest: 'wrong digest',
  /** Advertise a different definition of the selected tool. */
  ToolChanged: 'tool definition changed',
  /** Withdraw the publication of this tool. */
  Unpublished: 'unpublished',
  /** Revoke access to the Memory scope. */
  Revoked: 'revoked',
  /** Interleave a catalogue change with the initial selection. */
  Preparation: 'preparation',
  /** Recheck the catalogue just before returning text. */
  Release: 'release',
} as const;

/** Record the deadlines and lifetimes used when preparing private input. */
export const InitialTiming = {
  /** Complete the final access check within the original two seconds. */
  AccessDeadlineMs: 2_000,
  /** Keep a permission read open beyond the two-second deadline. */
  PastAccessDeadlineMs: 2_100,
  /** Limit the time allowed for initial membership and catalogue reads. */
  ReadTimeoutMs: 10_000,
  /** Give the selected fact a known expiry during preparation. */
  FactLifetimeMs: 60_000,
  /** Place the most recent check before the recorded catalogue expiry. */
  CatalogueAgeMs: 60_000,
  /** Move past the lifetime of the selected fact before release. */
  AdvanceToExpiryMs: 120_000,
  /** Allow the test installation and its projections to start. */
  SetupTimeoutMs: 120_000,
  /** Allow the test to seed the installation before measuring delivery. */
  HistoryTimeoutMs: 120_000,
} as const;
