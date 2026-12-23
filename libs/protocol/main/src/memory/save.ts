import {
  memoryTextSchema,
  memoryWrittenDataSchema,
  recordIdSchema as identifier,
} from '@opencrane/events';

const fields = memoryWrittenDataSchema.pick({ kind: true, pinned: true, expiresAt: true,
  sources: true, dependsOn: true });

const commandInput = fields.extend({ commandId: identifier, text: memoryTextSchema });

export { commandInput };
