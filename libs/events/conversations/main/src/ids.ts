/** @file Check identifiers before they become part of a conversation or its event subject. */
import { z } from 'zod';

/** Accept one chat identifier without spaces or characters that could change a NATS subject. */
export const chatIdSchema = z.string().min(1).max(200).regex(/^[^.*>\s]+$/u);
/** Keep the prefix for provider records out of user conversations. */
function isUserConversation(id: string) {
  return !id.startsWith('provider-');
}
/** Require a chat identifier outside the reserved provider namespace. */
export const conversationId = chatIdSchema.refine(isUserConversation, 'Reserved conversation prefix');
