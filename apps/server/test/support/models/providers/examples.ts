/** @file Pin the independent provider, permission and spending examples for these tests. */

/** Specify independent wire examples for provider credentials, tests and spending. */
export const VerificationExample = {
  /** Identify the owner when issuing a test session. */
  OwnerSubject: 'idp-owner',
  /** Keep all signed requests within the same organisation. */
  Organisation: 'org-acme',
  /** Use the origin that made the signed session. */
  Origin: 'https://app.example.test',
  /** Register a provider before saving any credentials. */
  Create: 'create',
  /** Show that a new key has entered the secret store. */
  Recorded: 'recorded',
  /** Distinguish a saved key from a proved connection. */
  SavedWithoutCheck: 'saved_unverified',
  /** Choose to proceed without a paid check. */
  Skip: 'skip',
  /** Show the saved decision to skip a model answer. */
  Skipped: 'skipped',
  /** Confirm the key worked without claiming a paid model answered. */
  Connected: 'connected_not_tested',
  /** Start without a saved reply or charge identifier. */
  Empty: '',
  /** Route a free reachability check to the provider. */
  ModelList: '/v1/models',
  /** Represent the response from the example model. */
  Message: 'message',
  /** Identify the text returned by a completed call. */
  Text: 'output_text',
  /** Ask the model for an answer with explicit consent. */
  PaidTest: 'test',
  /** Leave a verification unresolved until evidence becomes available. */
  Unconfirmed: 'unknown',
  /** Apply a limit to spending across the installation. */
  Global: 'global',
  /** Record refusal of the check before another charge. */
  BudgetRefused: 'budget_refused',
  /** Show that a paid check would exceed the limit. */
  TestOverBudget: 'model_test_budget_refused',
  /** Release the hold for an attempt that never left the Gateway. */
  NotDispatched: 'not_dispatched',
  /** Select the model list on the provider connection. */
  Models: 'models',
  /** Allow a separate grant to determine who may call the selected model. */
  GrantRoutes: 'model_access_routes',
  /** Set a replacement credential without disclosing its value. */
  Key: 'key',
  /** Observe who can administer the connection. */
  OwnerStream: 'member-owner',
  /** Show that the cost or reply is still uncertain. */
  TestUnconfirmed: 'model_test_unknown',
  /** Record a paid check that failed to return the requested answer. */
  TestFailed: 'model_test_fail',
  /** Save the attempt before forwarding a verification request. */
  Dispatched: 'provider.verification_dispatched',
  /** Start a check against one specific revision. */
  Requested: 'provider.verification_requested',
  /** Alter the model selection before reserving the charge. */
  Configuration: 'config',
  /** Change permission while a verification request is pending. */
  RoleChange: 'role',
  /** Identify a rejected save that must release a temporary credential. */
  OrphanKey: 'orphan-key',
  /** Record a failed request to the Gateway. */
  Error: 'error',
  /** Explain an authentication failure in the usage log. */
  RejectedToken: 'jwt_failed',
  /** Identify a check separately from ordinary user activity. */
  Verification: 'provider_verification',
  /** Hold money for the pending call. */
  Reserved: 'budget.reserved',
  /** Leave a priced verification unsettled while changing provider. */
  Paid: 'paid',
  /** Require evidence for an outstanding request without a hold. */
  Unreserved: 'unreserved',
  /** Pause new calls before switching to the selected connection. */
  Start: 'start',
  /** Link a saved provider response to the unsettled request. */
  Observed: 'effect.observed',
  /** Confirm that the budget writer authorised dispatch. */
  Admitted: 'budget.call_dispatch_admitted',
  /** Distinguish free reachability from a priced model response. */
  ProviderCheck: 'provider-reachability',
} as const;
