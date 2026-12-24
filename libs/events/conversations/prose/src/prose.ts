/** @file Check the text saved in a conversation before reading or replaying it. */
import { z } from 'zod';

import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';

/** Limit saved text to the size and characters supported by conversation storage. */
export const conversationProseSchema = storageSafeTextSchema.max(1_048_576);
const conversationProse = z.object({ utterance: conversationProseSchema });

/** Read only the checked utterance, ignoring other fields saved alongside the text. */
export function readConversationProse(value: unknown): string {
  return conversationProse.parse(value).utterance;
}
