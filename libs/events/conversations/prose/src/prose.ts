/** @file Check the text saved in a conversation before reading or replaying it. */
import { z } from 'zod';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';

const maximumConversationCodePoints = 1_048_576;

/** Limit saved text to the size and characters supported by conversation storage. */
export const conversationProseSchema = storageSafeTextSchema.max(maximumConversationCodePoints);

const conversationProse = z.object({ utterance: conversationProseSchema });
type SavedProse = z.output<typeof conversationProse>;

/** Return only the checked words, keeping the original whitespace. */
function readUtterance(message: SavedProse): string
{
  return message.utterance;
}

/** Read the text from a saved message or reject a missing or invalid utterance. */
export const conversationUtteranceSchema = conversationProse.transform(readUtterance);
