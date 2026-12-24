import { memoryWrittenDataSchema } from '@opencrane/events/memory';
import { recordIdSchema as identifier } from '@opencrane/events-fields/ids';
import { memoryTextSchema } from '@opencrane/events/memory-text';
import { z } from 'zod';

const fields = memoryWrittenDataSchema.pick({ kind: true, pinned: true, expiresAt: true });

const inputSchema = fields.extend({ commandId: identifier, expectedRevision: z.int().positive(),
  text: memoryTextSchema });

/** Only an assistant can supply the dependencies it loaded for this correction. */
export const memoryAgentCorrectionCommandSchema = inputSchema.extend({
  dependsOn: memoryWrittenDataSchema.shape.dependsOn,
});

export { inputSchema };
