/** @file Identify saved changes that confirm browser commands and displayed messages. */

import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { DecisionEventType } from '@opencrane/events-decisions';
import { FileEventType } from '@opencrane/events-files/names';

/** Confirm the saved event matches the change being checked. */
export const ConversationEvent = {
  /** The requested conversation now exists. */
  Created: ConversationEventType.Created,
  /** The message was recorded, independently of delivery. */
  Posted: ConversationEventType.MessagePosted,
  /** The member's archive choice was saved. */
  Archived: ConversationEventType.ArchiveSet,
  /** Confirm how far this member has read in the current join. */
  Read: ConversationEventType.ReadAdvanced,
  /** Stop accepting messages for the closed conversation. */
  Closed: ConversationEventType.Closed,
  /** Offer a saved attachment to members of this conversation. */
  FileUploaded: FileEventType.Uploaded,
  /** Remove a refused screenshot from the list of pending captures. */
  FileRejected: FileEventType.Rejected,
  /** Apply a file change reported by the assistant’s computer. */
  FileChanged: FileEventType.Changed,
  /** Record the start of a tool call that passed through the gateway. */
  ToolStarted: ComputerReportType.ToolCallStarted,
  /** Match the tool result to its start by the saved call id. */
  ToolFinished: ComputerReportType.ToolCallFinished,
  /** Show that a computer asked for unsupported consent without gaining access. */
  NativeConsentRefused: ComputerReportType.NativeConsentRefused,
  /** Explain a command’s recorded exit code without displaying private output. */
  CommandRan: ComputerReportType.CommandRan,
  /** Identify the first report for a new assistant reply. */
  TurnStarted: ComputerReportType.TurnStarted,
  /** Record that the member asked to interrupt the current reply. */
  StopRequested: ConversationEventType.TurnStopRequested,
  /** Confirm an assistant turn has finished. */
  TurnCompleted: ComputerReportType.TurnCompleted,
  /** Distinguish an interrupted or failed turn from a complete one. */
  TurnFailed: ComputerReportType.TurnFailed,
  /** Withdraw private output that the computer can no longer supply. */
  OutputLost: ComputerReportType.OutputLost,
  /** Record the permission or budget decision that applies to this turn. */
  DecisionRecorded: DecisionEventType.Recorded,
  /** Append a fragment of the assistant’s visible reply. */
  MessagePart: ComputerReportType.MessageDelta,
  /** Advance the read position only for the completed assistant message. */
  AssistantMessage: ComputerReportType.MessageCompleted,
} as const;
