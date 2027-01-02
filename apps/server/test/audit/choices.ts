/** @file Pin the saved audit values separately from the service that produces them. */

/** Give each test user a matching member ID and role in the test organisation. */
export const Reader = {
  /** Read the organisation history until access changes. */
  Admin: 'admin',
  /** Read only the history the member may see as a participant. */
  Member: 'member',
} as const;

/** Distinguish an authenticated user from a service or assistant writing an event. */
export const Principal = {
  /** Identify the human user behind a saved change. */
  Human: 'human',
  /** A service cannot stand in for the person who resolved a charge. */
  System: 'system',
  /** An agent cannot stand in for a human operator. */
  Agent: 'agent',
} as const;

/** Identify the saved changes shared by the dispatch and resolution examples. */
export const AuditEvent = {
  /** Record an invitation before the user joins. */
  Invited: 'member.invited',
  /** Admit the user with the role in the invitation. */
  Joined: 'member.joined',
  /** Remove the reader's administrator role. */
  RoleChanged: 'member.role_changed',
  /** Remove the reader from the organisation. */
  Removed: 'member.removed',
  /** Record whether the attempt was allowed. */
  DecisionRecorded: 'decision.recorded',
  /** Record a provider or tool result. */
  Observed: 'effect.observed',
} as const;

/** Keep the decision separate from evidence that the action ran. */
export const Decision = {
  /** The caller is authorised to proceed. */
  Allow: 'allow',
  /** The caller needs an additional approval. */
  Ask: 'ask',
  /** The caller has no permission to proceed. */
  Deny: 'deny',
} as const;

/** Distinguish what the audit reader knows from the outcome an adapter reported. */
export const AuditOutcome = {
  /** A saved record confirms the attempted action. */
  Recorded: 'recorded',
  /** The record cannot establish whether the call reached its destination. */
  Unknown: 'unknown',
  /** The call did not leave the gateway. */
  NotDispatched: 'not_dispatched',
  /** A service reported a successful operation. */
  Success: 'success',
} as const;

/** Require a successful event append before asking Server for the saved history. */
export const appendSucceeded = 'appended';

/** Put this value in protected evidence so a reply or log that leaks it fails the test. */
export const canary = 'private-arguments-upstream-reply-credential-canary';
