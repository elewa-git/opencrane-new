/** @file Check the choices Web uses to display a conversation from Server. */
import { z } from 'zod';

import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationMode } from '@opencrane/events-conversations/modes';

/** Check whether a conversation addresses a colleague, a group or an assistant. */
export const conversationModeSchema = z.enum(ConversationMode);

/** Identify whether the assistant belongs to this member or a team. */
export const assistantKindSchema = z.enum(AssistantKind);

const conversationStatuses = {
  /** The conversation is available. */
  Open: 'open',
  /** The assistant is still working. */
  Working: 'working',
  /** The turn completed. */
  Done: 'done',
  /** The conversation has been closed. */
  Closed: 'closed',
  /** The turn failed. */
  Failed: 'failed',
  /** The turn stopped before it finished. */
  Stopped: 'stopped',
  /** The conversation lost contact with the running turn. */
  Lost: 'lost',
} as const;

/** Check the most recent state reported for a conversation in the list. */
export const conversationStatusSchema = z.enum(conversationStatuses);
