import { z } from 'zod';

import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';

export const conversationProseSchema = storageSafeTextSchema.max(1_048_576);
const conversationProse = z.object({ utterance: conversationProseSchema });

export function readConversationProse(value: unknown): string {
  return conversationProse.parse(value).utterance;
}
