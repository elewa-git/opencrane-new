/** @file Keep side chat requests and expected replies independent of application constants. */

/** Names stored in the conversation and participation streams. */
export const ChatEvent = {
  Created: 'conversation.created',
  Closed: 'conversation.closed',
  ParticipantAdded: 'participant.added',
  ParticipantRemoved: 'participant.removed',
  Posted: 'message.posted',
  ResultPublished: 'conversation.child_result_published',
  TurnStarted: 'agent.turn_started',
  TurnCompleted: 'agent.turn_completed',
  TurnFailed: 'agent.turn_failed',
  OutputLost: 'agent.output_lost',
  MessageDelta: 'agent.message_delta',
  MessageCompleted: 'agent.message_completed',
} as const;

/** Subjects for the two histories, the side chat audience and the team. */
export const ChatStream = {
  Parent: 'conversation-parent',
  Child: 'conversation-child',
  ChildAudience: 'participation-child',
  ParentAudience: 'participation-parent',
  ChildTeam: 'team-child-team',
} as const;

/** Chat identifiers used in the side conversation fixture. */
export const Conversation = {
  Parent: 'parent',
  Child: 'child',
} as const;

/** Participant identifiers used in membership and visibility checks. */
export const Person = {
  Alice: 'alice',
  Bob: 'bob',
} as const;

/** Values accepted on the wire for a chat or its first turn. */
export const Mode = {
  AgentSession: 'agent_session',
  Restricted: 'restricted',
} as const;

/** A participant must explicitly accept the shared side chat. */
export const Join = {
  SharedChild: 'shared_child',
  ExplicitChild: 'explicit_child',
} as const;

/** Message author and content fields sent to Server. */
export const Content = {
  Human: 'human',
  Text: 'text',
} as const;

/** Status fields sent by Server and the event store. */
export const Reply = {
  Appended: 'appended',
  Refused: 'refused',
  Unavailable: 'unavailable',
} as const;

/** HTTP verbs used to read history or send a command. */
export const Method = {
  Get: 'GET',
  Post: 'POST',
} as const;

/** Ask Server for the events in a single chat. */
export const SocketCommand = {
  Subscribe: 'subscribe',
} as const;

/** Saved requests and the results of child activation attempts. */
export const ChildEvent = {
  Requested: 'conversation.child_requested',
  Activated: 'conversation.child_activated',
  StartFailed: 'conversation.child_start_failed',
  StopRequested: 'agent.turn_stop_requested',
} as const;

/** Member, team and conversation fields that determine access to the source. */
export const ChatAccess = {
  Member: 'member',
  Left: 'left',
  Team: 'team',
  Group: 'group',
  Owners: 'owners',
  Payer: 'payer',
} as const;

/** Content formats, authors and execution settings in saved input. */
export const MessageField = {
  System: 'system',
  Agent: 'agent',
  Markdown: 'markdown',
  MemoryFree: 'memory_free',
} as const;

/** A refusal to start the side conversation after checking access. */
export const ChildFailure = {
  AccessRefused: 'access_refused',
} as const;

/** Expected conversation, review and bridge fields for a requested side chat. */
export const StartWire = {
  Direct: 'direct',
  Queued: 'queued',
  Model: 'model',
  SharedOnly: 'shared_only',
  Acknowledged: 'ack',
} as const;
