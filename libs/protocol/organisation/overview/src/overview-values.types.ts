/** @file Name the available actions and the outcomes an overview can report. */

/** Distinguish a completed check from an unresolved task. */
export const OverviewPriority = {
  /** The source could not confirm what happened. */
  Unknown: 'unknown',
  /** A person must act before the task can proceed. */
  NeedsInput: 'needs_input',
  /** A check failed and needs attention. */
  Failure: 'failure',
  /** A dated row can appear under recent checks if its source is current. */
  Ready: 'ready',
} as const;

/** Identify the part of the organisation that reported a task or check. */
export const OverviewSourceName = {
  /** Invitation and membership checks. */
  People: 'people',
  /** Model provider connection checks. */
  Providers: 'providers',
  /** Tool registrations awaiting review. */
  Integrations: 'integrations',
  /** Spending effects requiring a check. */
  Spending: 'spending',
  /** Memory checks linked to a recorded change. */
  Memory: 'memory',
  /** Publication checks, including reports that the source is unavailable. */
  Publication: 'publication',
  /** Routine run results and requested attention. */
  Routines: 'routines',
} as const;

/** Choose the browser action offered for a checked task. */
export const OverviewAction = {
  /** Open the page that can confirm the outcome. */
  CheckStatus: 'check_status',
  /** Inspect the tools an integration offers. */
  ReviewTools: 'review_tools',
  /** Open People to check outstanding invitations. */
  ViewInvitationLinks: 'view_invitation_links',
  /** Follow the checked reference to the recorded change. */
  ViewEvidence: 'view_evidence',
} as const;

/** Say whether the latest check can support a current result. */
export const OverviewSourceStatus = {
  /** Use a valid check time from this source. */
  Current: 'current',
  /** Wait for the latest changes to appear. */
  Applying: 'applying',
  /** Warn that tasks from this source may be missing. */
  Unavailable: 'unavailable',
} as const;

/** Limit priorities to the task outcomes supplied by the server. */
export type OverviewPriority = typeof OverviewPriority[keyof typeof OverviewPriority];

/** Match each task to the named source of its checks. */
export type OverviewSourceName = typeof OverviewSourceName[keyof typeof OverviewSourceName];

/** Offer only a recognised action for a task. */
export type OverviewAction = typeof OverviewAction[keyof typeof OverviewAction];

/** Distinguish a complete result from pending or missing tasks. */
export type OverviewSourceStatus = typeof OverviewSourceStatus[keyof typeof OverviewSourceStatus];
