/** @file Name the Codex events a turn can forward to its report journal or desktop. */

/** Decide when to update a turn and when to finish processing it. */
export const CodexNotification = {
  /** A command or message has begun. */
  ItemStarted: 'item/started',
  /** The item now has its final result. */
  ItemCompleted: 'item/completed',
  /** Codex assigned an identity to the active turn. */
  TurnStarted: 'turn/started',
  /** Codex finished a turn and supplied its completion status. */
  TurnCompleted: 'turn/completed',
  /** A thread no longer accepts work in this process. */
  ThreadClosed: 'thread/closed',
  /** Text to append to the current assistant answer. */
  AgentMessageDelta: 'item/agentMessage/delta',
  /** Text to append to the assistant's progress summary. */
  ReasoningSummaryDelta: 'item/reasoning/summaryTextDelta',
  /** Append these command bytes when Codex provides the display output. */
  CommandOutputDelta: 'item/commandExecution/outputDelta',
  /** Replace the display output with a filtered snapshot from the supervisor. */
  CommandOutputSnapshot: 'item/commandExecution/outputSnapshot',
} as const;

/** Distinguish ordinary message activity from the execution of a local command. */
export const CodexItem = {
  /** The message that started the turn. */
  UserMessage: 'userMessage',
  /** A response written by the assistant. */
  AgentMessage: 'agentMessage',
  /** Progress information while Codex prepares its response. */
  Reasoning: 'reasoning',
  /** A shorter representation of earlier thread history. */
  ContextCompaction: 'contextCompaction',
  /** A local command that can appear on the shared desktop. */
  CommandExecution: 'commandExecution',
  /** Codex invoked a tool supplied by an MCP server. */
  McpToolCall: 'mcpToolCall',
} as const;

/** Identify the native outcomes that can confirm a turn has stopped. */
export const CodexTurnStatus = {
  /** Codex finished producing the reply. */
  Completed: 'completed',
  /** Codex stopped work in response to an interruption. */
  Interrupted: 'interrupted',
  /** Codex ended the turn because processing failed. */
  Failed: 'failed',
} as const;
