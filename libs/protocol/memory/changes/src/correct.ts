/** @file Check corrections before Memory decides whether to replace a revision. */

import { memoryRevisionIdentitySchema, memoryWrittenDataSchema } from '@opencrane/events-memory-records';
import { memoryTextSchema } from '@opencrane/events-memory-text';
import { recordIdSchema } from '@opencrane/events-fields/ids';

const fields = memoryWrittenDataSchema.pick({
  kind: true,
  pinned: true,
  expiresAt: true,
});

/** Keep the text and the revision a member reviewed together in one correction. */
export const memoryCorrectionCommandSchema = fields.extend({
  commandId: recordIdSchema,
  expectedRevision: memoryRevisionIdentitySchema.shape.revision,
  text: memoryTextSchema,
});

/** Only an assistant can supply the dependencies it loaded for this correction. */
export const memoryAgentCorrectionCommandSchema = memoryCorrectionCommandSchema.extend({
  dependsOn: memoryWrittenDataSchema.shape.dependsOn,
});
