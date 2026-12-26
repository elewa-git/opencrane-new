/** @file Name the independent report examples used across the three spending endpoints. */

/** Keep filters, wire states and simulated failures separate from the report implementation. */
export const SpendingExample = {
  /** Save the charges in the organisation under test. */
  Silo: 'acme',
  /** Use the session that belongs to the paying organisation. */
  Organisation: 'org-acme',
  /** Exclude records and sessions from another installation. */
  Foreign: 'foreign',
  /** Use a former member’s session. */
  Removed: 'removed',
  /** Leave this recorded member out of the permission store. */
  Denied: 'denied',
  /** Choose the first group that pays for model calls. */
  Sales: 'sales',
  /** Keep the other payer separate from Sales. */
  Support: 'support',
  /** Filter the report by the Sales assistant. */
  SalesAssistant: 'sales-assistant',
  /** Filter the report by the Support assistant. */
  SupportAssistant: 'support-assistant',
  /** Remove the caller while the report is loading. */
  MemberRemoved: 'member.removed',
  /** Read the current owner before releasing a report. */
  OwnerStream: 'member-owner',
  /** Identify the budget events that supply the totals. */
  BudgetStream: 'budget-acme',
  /** Record actual use after an external call. */
  Observed: 'effect.observed',
  /** Record a call with no confirmed cost. */
  Uncertain: 'effect.uncertain',
  /** Apply a later decision about the cost. */
  Resolved: 'effect.resolved',
  /** Simulate a provider with no usage record. */
  MissingUsage: 'missing_usage',
  /** Indicate that a provider completed the call. */
  Success: 'success',
  /** Show the final amount charged for the call. */
  Settled: 'settled',
  /** Use a receipt to support a manual settlement. */
  ProviderReceipt: 'provider_receipt',
  /** Keep an unconfirmed outcome distinct from a zero charge. */
  OutcomeUnknown: 'outcome_unknown',
  /** Await application of a saved settlement. */
  Pending: 'resolution_pending',
  /** Show that usage or its priority is not confirmed. */
  Unconfirmed: 'unknown',
  /** Open the recorded evidence from the organisation overview. */
  ViewEvidence: 'view_evidence',
  /** Read the default page without a continuation or filter. */
  Empty: '',
  /** Read the latest charge for each permit. */
  CurrentRoute: '/current-effects',
  /** Read the recorded changes in order. */
  HistoryRoute: '/effects',
  /** Choose the first of two different continuation characters. */
  FirstByte: 'A',
  /** Replace a continuation character without using its original value. */
  OtherByte: 'B',
  /** Withhold all report details after an access refusal. */
  Refused: 'refused',
  /** Require a new first page for an invalid continuation. */
  Restart: 'restart',
  /** Withhold the report when the source cannot be checked. */
  Unavailable: 'unavailable',
  /** Interrupt the database query. */
  Failed: 'failed',
  /** Request a malformed continuation. */
  Bad: 'bad',
  /** Supply an invalid continuation in the request URL. */
  BadQuery: 'continuation=bad',
  /** Keep a read pending while the authority deadline passes. */
  Slow: 'slow',
  /** Advance the generation before the report is returned. */
  Rebuild: 'rebuild',
  /** Save unrelated activity during a report read. */
  Chat: 'chat',
  /** Combine removal with a failed read. */
  RemoveFailed: 'remove-failed',
  /** Combine a role change with a failed read. */
  DemoteFailed: 'demote-failed',
  /** Simulate a missing reporting table. */
  Missing: 'missing',
  /** Return an invalid charge state. */
  Malformed: 'malformed',
  /** Ask the report to read an older projection version. */
  Old: 'old',
  /** Remove the projection checkpoint. */
  Absent: 'absent',
  /** Leave the projection behind the saved records. */
  Lag: 'lag',
} as const;
