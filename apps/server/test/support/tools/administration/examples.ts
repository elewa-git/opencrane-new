/** @file Keep independently specified administration values stable across service changes. */

/** Specify the expected requests, responses and saved changes independently of the service. */
export const AdministrationExample = {
  /** Use the test installation shared by the register and the budget writer. */
  Silo: 'test',
  /** Authenticate with the test administrator’s signed identity. */
  AdminSubject: 'oidc-amina',
  /** Read the stream that records changes to the administrator’s role. */
  AdminStream: 'member-amina',
  /** Refuse a session issued for a different organisation. */
  WrongSilo: 'wrong_silo',
  /** Refuse the request when the current role lacks permission. */
  AdminRequired: 'admin_required',
  /** Tell the reader which roles can use the page. */
  AdminNotice: 'Owner or Admin',
  /** Change the reader’s access while loading history. */
  Membership: 'membership',
  /** Add a chat event while loading history without changing membership. */
  Chat: 'chat',
  /** Record a request that failed the permission check. */
  Deny: 'deny',
  /** Hide private details behind the public refusal reason. */
  RequestRefused: 'request_refused',
  /** Detect whether a private approval leaked into the activity feed. */
  PrivateApproval: 'private-approval-canary',
  /** Confirm that the requested operation was never started. */
  NotDispatched: 'not_dispatched',
  /** Show the permitted request in the administrator’s history. */
  ModelAllowed: 'model_allowed',
  /** Distinguish a completed permission check from a failed lookup. */
  Ok: 'ok',

  /** Read the register while an installation request is pending. */
  Register: 'register',
  /** Use a server selected from the catalogue. */
  Catalogue: 'catalogue',
  /** Identify the remote pricing service in the register. */
  PricingServer: 'pricing',
  /** Specify a server by its address. */
  RemoteAddress: 'remote_url',
  /** Show a server whose status is still being checked. */
  Checking: 'checking',
  /** Refuse an unsafe locator before saving a registration. */
  InvalidRequest: 'invalid_request',
  /** Exercise discovery that requires a sign-in. */
  Protected: 'protected',
  /** Discover tools without authenticating to the remote service. */
  Public: 'public',
  /** Show the administrator that discovery cannot yet continue. */
  NeedsInput: 'needs_input',
  /** Explain why discovery stopped without a catalogue. */
  DiscoverySignIn: 'discovery_sign_in',
  /** Handle a request for server metadata. */
  DiscoverServer: 'server/discover',
  /** Return a complete response from the discovery fixture. */
  Complete: 'complete',
  /** Save the remote catalogue so replay does not contact the server. */
  Discovered: 'mcp.server_discovered',
  /** Identify the tool that only reads records. */
  Read: 'read',
  /** Describe the example tool for the reviewer. */
  UseRecord: 'Use a record',
  /** Describe the read and update operations in the example. */
  UpdateRecord: 'Read or update a record',
  /** Declare named arguments on a remote tool. */
  ObjectSchema: 'object',

  /** Keep all access blocked until the catalogue has been reviewed. */
  AwaitingReview: 'pending_review',
  /** Change a review independently of a publication. */
  Review: 'review',
  /** Save the administrator’s decisions on the discovered tools. */
  ReviewedServer: 'mcp.server_reviewed',
  /** Find every copy of the submitted policy command. */
  PolicyEdit: 'policy-write',
  /** Alter the digest that identifies the catalogue. */
  Hash: 'hash',
  /** Alter a single tool definition. */
  Definition: 'definition',
  /** Use a sequence older than the current revision. */
  Stale: 'stale',
  /** Supply the wrong policy revision. */
  Revision: 'revision',
  /** Point the review at another connection. */
  Connection: 'connection',
  /** Supply an account type that was never configured. */
  Account: 'account',
  /** Omit one tool from the review. */
  Incomplete: 'incomplete',
  /** Claim the review was submitted by a different administrator. */
  ForgedAdmin: 'forged-admin',
  /** Submit a change from an origin outside the installation. */
  Origin: 'origin',
  /** Remove the price needed to support the decision. */
  Cost: 'cost',
  /** Use evidence whose validity has ended. */
  Expired: 'expired',
  /** Omit evidence required when asking the user for confirmation. */
  AskDetails: 'ask-details',
  /** Omit evidence required for access without confirmation. */
  AllowDetails: 'allow-details',
  /** Refer to a different position in the event stream. */
  Position: 'position',
  /** Include private data that must stay out of events and replies. */
  Secret: 'secret',
  /** Withdraw approval of an unsafe server. */
  RejectedServer: 'mcp.server_rejected',
  /** Record the latest check of the published catalogue. */
  CheckedCatalogue: 'mcp.catalogue_checked',
  /** Reject a remote address that failed the network access check. */
  UnsafeAddress: 'ssrf_guard_failed',
  /** Test the effect of an absent review on publication. */
  Reviewed: 'reviewed',
  /** Check the settings used when starting the server. */
  Startup: 'startup',
  /** Check that the review is still in date. */
  Expiry: 'expiry',
  /** Identify a hosted installation by its original command. */
  Hosted: 'hosted',
  /** Confirm that the change was saved and applied. */
  Applied: 'applied',

  /** Read the spending history for this installation. */
  BudgetStream: 'budget-test',
  /** Set one limit across the installation. */
  Global: 'global',
  /** Read the list of unsettled calls. */
  List: 'list',
  /** Inspect the evidence for one unsettled call. */
  Detail: 'detail',
  /** Return a hold after proving that no call was dispatched. */
  Released: 'released',
  /** Cite the record of whether a request was sent. */
  DispatchRecord: 'dispatch_record',
  /** Record the final charge against the original hold. */
  Settled: 'settled',
  /** Cite the provider’s evidence of the final charge. */
  ProviderReceipt: 'provider_receipt',
  /** Apply the ceiling to a calendar month. */
  Monthly: 'monthly',
  /** Prevent further spending when the ceiling becomes zero. */
  ZeroCeiling: 'zero_ceiling',
  /** Check that the change recorded no stop. */
  NotRecorded: 'not_recorded',
  /** Record the request to stop paid work. */
  Stopping: 'stopping',
  /** Simulate an incomplete history read. */
  Lagging: 'lagging',
  /** Apply the ceiling to a specific payment group. */
  PayingGroup: 'paying_group',
  /** Change the payer while an editor still has the previous one selected. */
  Payer: 'payer',
  /** Refuse a choice that the administrator can no longer select. */
  ChoiceUnavailable: 'spending_choice_unavailable',

  /** Collect a service failure while continuing to release the other resources. */
  Rejected: 'rejected',
  /** Start without any output from the Web development server. */
  Empty: '',
} as const;
