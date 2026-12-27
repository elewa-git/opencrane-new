/** @file Check the saved preference fields before a command or the chat list relies on them. */
import { z } from 'zod';

import {
  conversationArchiveSetDataSchema,
  conversationReadAdvancedDataSchema,
} from '@opencrane/events-conversations-membership/preferences';

/** Accept either of the two preference records, an archive choice or a read position. */
export const preferenceData = conversationArchiveSetDataSchema.or(conversationReadAdvancedDataSchema);

/** Check a required text field without limiting its length. */
export const text = z.string();

/** Find which conversation a displayed event belongs to. */
export const conversationReference = z.object({ conversationId: text });

const integer = z.int();

const position = integer.nonnegative();

const savedChoice = z.object({
  archived: z.boolean(),
  archivePosition: position,
  throughPosition: position,
  throughEventId: text.optional(),
});

/** Check the choices joined to a chat list row, or null when none are saved. */
export const listState = savedChoice.nullable();
