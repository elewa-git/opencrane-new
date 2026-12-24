/** @file Identify saved changes that confirm browser commands and displayed messages. */

/** Confirm the saved event matches the change being checked. */
export const ConversationEvent = {
  /** The requested conversation now exists. */
  Created: 'conversation.created',
  /** The message was recorded, independently of delivery. */
  Posted: 'message.posted',
  /** The member's archive choice was saved. */
  Archived: 'conversation.archive_set',
  /** Confirm how far this member has read in the current join. */
  Read: 'conversation.read_advanced',
  /** Stop accepting messages for the closed conversation. */
  Closed: 'conversation.closed',
  /** Offer a saved attachment to members of this conversation. */
  FileUploaded: 'file.uploaded',
  /** Remove a refused screenshot from the list of pending captures. */
  FileRejected: 'file.rejected',
  /** Apply a file change reported by the assistant’s computer. */
  FileChanged: 'agent.file_changed',
  /** Record the start of a tool call that passed through the gateway. */
  ToolStarted: 'agent.tool_call_started',
  /** Match the tool result to its start by the saved call id. */
  ToolFinished: 'agent.tool_call_finished',
  /** Show that a computer asked for unsupported consent without gaining access. */
  NativeConsentRefused: 'agent.native_consent_refused',
  /** Explain a command’s recorded exit code without displaying private output. */
  CommandRan: 'agent.command_ran',
  /** Identify the first report for a new assistant reply. */
  TurnStarted: 'agent.turn_started',
  /** Record that the member asked to interrupt the current reply. */
  StopRequested: 'agent.turn_stop_requested',
  /** Confirm an assistant turn has finished. */
  TurnCompleted: 'agent.turn_completed',
  /** Distinguish an interrupted or failed turn from a complete one. */
  TurnFailed: 'agent.turn_failed',
  /** Withdraw private output that the computer can no longer supply. */
  OutputLost: 'agent.output_lost',
  /** Record the permission or budget decision that applies to this turn. */
  DecisionRecorded: 'decision.recorded',
  /** Append a fragment of the assistant’s visible reply. */
  MessagePart: 'agent.message_delta',
  /** Advance the read position only for the completed assistant message. */
  AssistantMessage: 'agent.message_completed',
} as const;
