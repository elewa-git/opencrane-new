import {
  memoryTextSchema,
  memoryWrittenDataSchema,
  recordIdSchema as identifier,
} from '@opencrane/events';
import { z } from 'zod';

const fields = memoryWrittenDataSchema.pick({ kind: true, pinned: true, expiresAt: true });

const inputSchema = fields.extend({ commandId: identifier, expectedRevision: z.int().positive(),
  text: memoryTextSchema });

export { inputSchema };
