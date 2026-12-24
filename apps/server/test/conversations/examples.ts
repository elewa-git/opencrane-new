/** @file Keep the expected audit, access and Computer values independent of the service code. */

/** Specify what a user can do independently of their identity. */
export const AccessRole = {
  /** Control the organisation. */
  Owner: 'owner',
  /** Use resources shared with a member. */
  Member: 'member',
  /** Manage the group assistant. */
  Admin: 'admin',
} as const;

/** Keep each user’s requests and sessions separate. */
export const ActorId = {
  /** Create the shared assistant. */
  Owner: 'owner',
  /** Start the first private session. */
  Alice: 'alice',
  /** Use the same assistant from a different session. */
  Bob: 'bob',
} as const;

/** Send a read or a change to the authenticated route. */
export const HttpMethod = {
  /** Read the current state. */
  Read: 'GET',
  /** Submit a command. */
  Write: 'POST',
} as const;

/** Identify who owns the assistant. */
export const AssistantKind = {
  /** A group provides access and pays. */
  Team: 'team',
  /** An individual owns this assistant. */
  Personal: 'personal',
} as const;

/** Identify which capability the group or its assistant can use. */
export const GrantResource = {
  /** Permit a model. */
  Model: 'model',
  /** Permit a tool server. */
  ToolServer: 'mcp_server',
} as const;

/** Pin the event names used when reading and writing shared work. */
export const SharedEvent = {
  /** Record the initial owner. */
  OwnerClaimed: 'silo.owner_bootstrapped',
  /** Admit an invited user. */
  MemberJoined: 'member.joined',
  /** Give access to a resource. */
  GrantGiven: 'grant.given',
  /** Save the user’s request. */
  MessagePosted: 'message.posted',
  /** Admit a turn. */
  TurnStarted: 'agent.turn_started',
  /** Record a failed turn. */
  TurnFailed: 'agent.turn_failed',
  /** Close a successful turn. */
  TurnCompleted: 'agent.turn_completed',
  /** Stop accepting Computer output. */
  ComputerClosed: 'computer.turn_closed',
  /** Report missing output. */
  OutputLost: 'agent.output_lost',
  /** Stream one part of an answer. */
  MessageDelta: 'agent.message_delta',
  /** Finish an answer. */
  MessageCompleted: 'agent.message_completed',
  /** Record a masked command preview. */
  CommandRan: 'agent.command_ran',
  /** Save the Computer assigned to the turn. */
  ComputerStarted: 'computer.turn_started',
  /** Invite a new member. */
  MemberInvited: 'member.invited',
  /** Apply an updated role. */
  MemberRoleChanged: 'member.role_changed',
  /** Create the assistant for this session. */
  AssistantCreated: 'assistant.created',
  /** Reserve the Computer. */
  ComputerClaimed: 'computer.claimed',
  /** Confirm the Computer can receive requests. */
  ComputerReady: 'computer.ready',
  /** Open the conversation. */
  ConversationCreated: 'conversation.created',
  /** Begin publishing a file. */
  PublicationStarted: 'agent.file_publication_started',
  /** Store a tool dispatch result. */
  DispatchRecorded: 'tool.dispatch_recorded',
} as const;

/** Distinguish acknowledgements from commands on the live connection. */
export const SessionFrame = {
  /** Request updates for one conversation. */
  Subscribe: 'subscribe',
  /** Decline the requested subscription. */
  Refused: 'refused',
  /** Acknowledge a message. */
  Ack: 'ack',
  /** Ask the Computer to start a turn. */
  Turn: 'turn',
  /** Rejoin a running session. */
  Resume: 'resume',
  /** Confirm the listener can receive live events. */
  Ready: 'ready',
  /** Deliver a saved event. */
  Event: 'event',
} as const;

/** Compare the saved state with the reply to a command. */
export const WorkStatus = {
  /** The event was saved. */
  Appended: 'appended',
  /** A Computer is being assigned. */
  Claiming: 'claiming',
  /** The turn began. */
  Started: 'started',
  /** The turn failed. */
  Failed: 'failed',
  /** The turn finished. */
  Completed: 'completed',
} as const;

/** Keep personal and group execution choices distinct. */
export const Execution = {
  /** Run a private team turn with limited context. */
  Restricted: 'restricted',
  /** Start without loading remembered context. */
  MemoryFree: 'memory_free',
} as const;

/** Mark a user message and its content independently of the service defaults. */
export const MessageField = {
  /** Attribute the saved message or change to a person. */
  Human: 'human',
  /** Send plain text. */
  Text: 'text',
  /** Identify output from the assistant. */
  Agent: 'agent',
  /** Identify a service record. */
  System: 'system',
} as const;

/** Identify a session and the source of the history it can use. */
export const SessionContext = {
  /** Open an assistant conversation. */
  Agent: 'agent_session',
  /** Show only the side conversation. */
  Child: 'shared_child',
} as const;

/** Identify which step the test Computer received. */
export const BridgeCommand = {
  /** Allocate a new thread. */
  ThreadStart: 'thread/start',
  /** Run a turn in that thread. */
  TurnStart: 'turn/start',
} as const;

/** Choose the formats used to write and read the test signing keys. */
export const SigningFormat = {
  /** Export the private key for the issuer. */
  Private: 'pkcs8',
  /** Export the public key for the reader. */
  Public: 'spki',
} as const;

/** Keep the identifiers used in permission checks independent of the result. */
export const AccessCase = {
  /** Own the shared assistant. */
  Sales: 'sales',
  /** Withdraw the group that pays for a turn. */
  Payer: 'payer',
  /** Find the assistant with a separate payer. */
  BillingAssistant: 'team-billing-assistant',
  /** Apply the grant across the organisation. */
  Global: 'global',
} as const;

/** Identify the exact history lookup at which a test intervenes. */
export const ContextStream = {
  /** Read a long history. */
  Long: 'conversation-long-context-alice',
  /** Fail the history read. */
  Unavailable: 'conversation-context-unavailable-alice',
  /** Remove the member while reading history. */
  Removed: 'conversation-removed-context-alice',
} as const;
