/** @file Validate the scope and fact identifiers before Memory reads a change request. */
import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Check the fact path before Memory resolves the scope for the requester. */
export const memoryChangeTargetSchema = z.strictObject({
  scopeId: z.string(),
  memoryId: recordIdSchema,
});
