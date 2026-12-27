/** @file Check a new fact and let Web validate the same text before submission. */
import { memoryWrittenDataSchema } from '@opencrane/events-memory-records';
import { recordIdSchema as identifier } from '@opencrane/events-fields/ids';
import { memoryTextSchema } from '@opencrane/events-memory-text';

const fields = memoryWrittenDataSchema.pick({
  kind: true,
  pinned: true,
  expiresAt: true,
  sources: true,
  dependsOn: true,
});

/** Require the command id, text and settings for one saved fact or preference. */
export const commandInput = fields.extend({ commandId: identifier, text: memoryTextSchema });
