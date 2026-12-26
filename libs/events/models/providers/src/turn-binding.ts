/** @file Tie a provider to the exact saved selection used by a turn and its spending hold. */

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';

/** Require both the provider ID and the saved position that selected it. */
export const providerTurnBindingSchema = z.object({
  providerId: recordIdSchema,
  bindingSequence: z.int().positive(),
}).strict();

/** Accept older records with neither field and reject incomplete selections. */
function hasCompleteProviderBinding(data: {
  providerId?: string | undefined;
  bindingSequence?: number | undefined;
}) {
  return (data.providerId === undefined) === (data.bindingSequence === undefined);
}

const optionalProviderFieldsSchema = providerTurnBindingSchema.partial();
/** Check records that may predate the first saved provider choice. */
export const optionalProviderTurnBindingSchema = optionalProviderFieldsSchema
  .refine(hasCompleteProviderBinding, 'Provider and binding position must appear together');
