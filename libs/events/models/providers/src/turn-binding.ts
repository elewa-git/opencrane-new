/** @file Tie a provider to the exact saved selection used by a turn and its spending hold. */

import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Identify the model choice for an ordinary chat turn. */
export const chatTask = 'chat_turn';

const integer = z.int();

/** Require both the provider ID and the saved position that selected it. */
export const providerTurnBindingSchema = z.strictObject({
  providerId: recordIdSchema,
  bindingSequence: integer.positive(),
});

const optionalProviderFieldsSchema = providerTurnBindingSchema.partial();
type OptionalProviderFields = z.infer<typeof optionalProviderFieldsSchema>;

/** Accept older records with neither field and reject incomplete selections. */
function hasCompleteProviderBinding(data: OptionalProviderFields)
{
  return (data.providerId === undefined) === (data.bindingSequence === undefined);
}

/** Check records that may predate the first saved provider choice. */
export const optionalProviderTurnBindingSchema = optionalProviderFieldsSchema
  .refine(hasCompleteProviderBinding, 'Provider and binding position must appear together');
