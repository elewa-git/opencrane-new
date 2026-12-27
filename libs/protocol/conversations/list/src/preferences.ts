/** @file Check archive choices and read positions for one period of conversation membership. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';

/** Tell Server which part of a member's conversation list to update. */
export const DirectAction = {
  /** Change visibility only for the member who issued this command. */
  Archive: 'archive',
  /** Advance the last read position for the selected membership. */
  Read: 'read',
} as const;

const position = z.int();
const archiveCommand = z.strictObject({
  id: chatIdSchema,
  action: z.literal(DirectAction.Archive),
  joinEventId: chatIdSchema,
  archived: z.boolean(),
  expectedArchivePosition: position.nonnegative(),
});

const readCommand = z.strictObject({
  id: chatIdSchema,
  action: z.literal(DirectAction.Read),
  joinEventId: chatIdSchema,
  throughPosition: position.positive(),
  throughEventId: chatIdSchema,
});

/** Check the submitted command shape before comparing it with the current join and history. */
export const chatStateCommandSchema = z.discriminatedUnion('action', [archiveCommand, readCommand]);
