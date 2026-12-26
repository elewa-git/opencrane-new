/** @file Check a provider command before recording it or issuing a dispatch permit. */
import { z } from 'zod';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import { recordIdSchema } from '@opencrane/events-fields/ids';

const id = recordIdSchema;
const modelId = providerModelIdSchema;
const common = { providerId: id, commandId: id, expectedRevision: z.int().positive() };
/** Require a priced model and consent for a paid check. Refuse extra fields on all actions. */
export const providerVerificationSchema = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.enum(['reachability', 'skip']) }).strict(),
  z.object({ ...common, action: z.literal('test'), model: modelId,
    priceTableId: id, consent: z.literal(true) }).strict(),
]);
