import { z } from 'zod';
import { addonRequestInputSchema, addonDecisionInputSchema, recordIdSchema }
  from '@opencrane/events';

export { addonRequestInputSchema, addonDecisionInputSchema };
const addonRequestRowSchema = addonRequestInputSchema.extend({
  requestedBy: recordIdSchema,
  requesterName: z.string(),
  requestedAt: z.iso.datetime(),
  decision: addonDecisionInputSchema.nullable(),
});
export const addonRequestsSchema = z.strictObject({
  rows: z.array(addonRequestRowSchema),
  tools: z.array(z.strictObject({ serverId: recordIdSchema, name: z.string() })),
});
export type AddonRequestRow = z.infer<typeof addonRequestRowSchema>;
