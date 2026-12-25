/** @file Keep turn identifiers, execution choices and message formats consistent on replay. */
import { z } from 'zod';
import { id } from '@opencrane/events-fields';

/** Tie every turn report to one conversation and one attempt to answer. */
export const turnIdentityFields = { conversationId: id, turnId: id };

/** Keep the status passed from Computer reports to admission and recovery. */
export const TurnStatus = {
  /** Bind an open turn to the Computer that accepted it. */
  Started: 'started',
  /** Close a turn after the Computer finishes its reply. */
  Completed: 'completed',
  /** Close a turn without a successful reply, including a failure before admission. */
  Failed: 'failed',
} as const;

/** Name the restrictions attached to a saved turn. */
export const TurnExecutionMode = {
  /** Apply the restrictions recorded for a turn that may use Memory. */
  Restricted: 'restricted',
  /** Work without access to Memory. */
  MemoryFree: 'memory_free',
} as const;

/** Validate the recorded mode when one accompanies the start of a turn. */
export const turnExecutionModeSchema = z.enum(Object.values(TurnExecutionMode));

/** Keep shared turns limited to material that can be shared with the conversation. */
export const sharedOnly = 'shared_only';

/** Require the shared class when a turn supplies a sharing restriction. */
export const turnSharingClassSchema = z.literal(sharedOnly);

/** Describe how to display a reply without changing its saved text. */
export const MessageContentType = {
  /** Display the message as plain text. */
  Text: 'text',
  /** Interpret the message as Markdown. */
  Markdown: 'markdown',
} as const;

/** Accept the same formats on posted messages and assistant replies. */
export const messageContentTypeSchema = z.enum(Object.values(MessageContentType));

/** Record that Codex confirmed the matching native turn has ended, even if it failed. */
export const nativeTurnCompleted = 'turn_completed';

/** Identify a stop that comes from spending controls instead of a member. */
export const TurnStopReason = {
  /** Stop work for the budget request identified by the saved stop id. */
  Budget: 'budget',
} as const;

/** Tell the Computer to close the private process when its conversation has ended. */
export const conversationClosedReason = 'conversation_closed';
