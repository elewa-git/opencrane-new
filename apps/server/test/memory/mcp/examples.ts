/** @file Supply independent request and event examples for exact Memory tool checks. */

/** Record the reviewed Memory operations independently of the server catalogue. */
export const MemoryTool = {
  /** Look up saved facts matching a query. */
  Recall: 'recall',
  /** Save a new fact derived from the turn. */
  Remember: 'remember',
  /** Replace an existing revision. */
  Correct: 'correct',
  /** Withdraw a previously loaded fact. */
  Forget: 'forget',
} as const;

/** Choose which operations the tool server makes available to the assistant. */
export const ToolMode = {
  /** Permit a call when the grant and scope also allow it. */
  Allow: 'allow',
  /** Require a separate approval. */
  Ask: 'ask',
  /** Refuse every call. */
  Block: 'block',
} as const;

/** Identify the three possible owners of a Memory collection. */
export const MemoryScope = {
  /** Keep the requester’s own collection private. */
  Person: 'person',
  /** Read notes belonging to the assistant. */
  Notes: 'assistant_notes',
  /** Read facts shared with the requester’s team. */
  Group: 'group',
} as const;

/** Target only the stream which the test needs to hold back or change. */
export const MemoryStream = {
  /** Record the selected turn and its loaded facts. */
  Conversation: 'conversation-conversation',
  /** Check whether the assistant can still act. */
  Assistant: 'assistant-assistant',
  /** Check whether the requester is still a member. */
  Member: 'member-alice',
  /** Record when the Computer starts or closes the turn. */
  Computer: 'computer-assistant',
} as const;

/** Keep the selected turn, server and fact stable when varying the proof. */
export const MemoryExample = {
  /** Bind the request to the silo running the local services. */
  Silo: 'test',
  /** Select the conversation whose references are loaded into the current turn. */
  Conversation: 'conversation',
  /** Use a regular chat turn for the access checks. */
  ChatTurn: 'chat_turn',
  /** Check the member can act for the selected assistant. */
  AssistantAccess: 'assistant_access',
  /** Bill a private session to the member’s own group. */
  PersonalPayer: 'personal-default',
  /** Limit access to the facts loaded by this turn. */
  Private: 'private',
  /** Report the refusal for writes outside the requester’s collection. */
  PersonalOnly: 'agent_person_scope_only',
  /** Present evidence from a different turn. */
  OtherTurn: 'other-turn',
  /** Present a tool request bound to another thread. */
  OtherThread: 'other-thread',
  /** Use an assistant grant separately from the member grant. */
  Assistant: 'assistant',
  /** Correct or forget the earlier fact. */
  Target: 'fact_21',
  /** Keep this fact pinned during exact search. */
  Pinned: 'fact_22',
  /** Match both initial references on the first page. */
  Query: 'deliver',
  /** Expect an explicit refusal with no saved change. */
  Refused: 'refused',
  /** Remove the evidence being tested. */
  Missing: 'missing',
  /** Test a preparation or fact past its valid time. */
  Expired: 'expired',
  /** Move the clock across an authority deadline. */
  Expiry: 'expiry',
  /** Indicate that no extra information is present. */
  None: 'none',
  /** End the conversation before publishing a result. */
  Closed: 'closed',
  /** Identify the turn whose proof authorises the request. */
  Turn: 'turn',
  /** Identify the Computer selected for the turn. */
  Computer: 'computer',
  /** Report when no further cleanup attempt will run. */
  CleanupExhausted: 'retry_exhausted',
  /** Distinguish a new fact from a correction. */
  Written: 'memory.written',
  /** Withdraw access to an entire conversation. */
  ConversationClosed: 'conversation.closed',
  /** Mark the references delivered on the first input. */
  InitialDelivery: 'initial',
  /** Record that the backend received no signed pass. */
  EmptyPass: '',
} as const;

/** Keep the model budget and request identity consistent across isolated Memory services. */
export const MemoryServer = {
  /** Select the installed Memory connection on this server. */
  Connection: 'server',
  /** Bind the proof to one running Memory backend. */
  Generation: 'memory-instance',
  /** Set the daily limit without using real provider credentials. */
  DailyCents: 2_000,
  /** Give the test member enough monthly credit for every call. */
  MonthlyCents: 20_000,
  /** Select the model offered by the test gateway. */
  Model: 'gpt-6-luna',
  /** Let each case decide which assistant and member grants to issue. */
  Manual: 'manual',
  /** Match this protocol revision in both headers and signed metadata. */
  Protocol: '2026-07-28',
  /** Bind preparation and execution to the same signed request. */
  RequestId: '11111111-1111-4111-8111-111111111111',
  /** Keep the call added during a grant check distinct. */
  ConcurrentRequestId: '22222222-2222-4222-8222-222222222222',
} as const;

/** Set independent limits for fixture startup, short grants and intentionally delayed requests. */
export const MemoryTime = {
  /** Convert between token timestamps in seconds and wall time in milliseconds. */
  MillisecondCount: 1_000,
  /** Leave enough time for first reads of membership and grant streams. */
  PermissionReadMs: 10_000,
  /** Bound a test that delays a reply during preparation. */
  PreparationTestMs: 40_000,
  /** Keep a test revision until the expiry case advances the clock. */
  FactLifetimeMs: 100_000,
  /** Move beyond the turn token’s two-minute lifetime. */
  ExpiredTurnMs: 121_000,
  /** Keep the reviewed Memory catalogue valid during the test. */
  CatalogueLifetimeMs: 300_000,
  /** Allow the fixture to start its isolated processes. */
  SetupMs: 120_000,
  /** Require an incomplete request or local child to close within this period. */
  CleanupMs: 2_000,
  /** Keep the test fact or turn alive until the test changes its expiry. */
  LifetimeMs: 60_000,
  /** Use the real validity window for a signed tool call. */
  PassMs: 2_000,
  /** Delay a write past its authority deadline. */
  LateWriteMs: 2_100,
  /** Let a backend read run past the original grant. */
  SlowReadMs: 2_200,
} as const;

/** Record changes to the reviewed policy or a tool call while a check is in progress. */
export const MemoryEvent = {
  /** Remove one holder’s access to a collection or tool server. */
  GrantRevoked: 'grant.revoked',
  /** Apply a new approval requirement to one operation. */
  ModeSet: 'mcp.tool_mode_set',
  /** Record an independent dispatch without changing the current turn’s permissions. */
  Admitted: 'mcp.dispatch_admitted',
} as const;
