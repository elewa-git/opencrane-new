/**
 * @file Describe the saved chat, uploads and session used to choose what a computer receives next.
 */
import type { fileUploadedDataSchema } from '@opencrane/events-files';
import type { listConversations } from '@opencrane/projections-conversations-feed/reading';
import type { z } from 'zod';
import type { chatHistory } from '@opencrane/conversations-writes';

/** Use the saved chat and participation order for both delivery and history checks. */
export type ChatRows = Awaited<ReturnType<typeof chatHistory>>;
/** Keep the file details recorded when the upload was accepted. */
export type Upload = z.infer<typeof fileUploadedDataSchema>;
type Conversation = Awaited<ReturnType<typeof listConversations>>[number];
/** Send messages to an assistant only for conversations with an assistant session. */
export type AgentSession = Extract<Conversation, {
  /** Leave out direct and group chats, which have no assistant to run. */
  mode: 'agent_session';
}>;
