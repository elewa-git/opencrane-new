/** @file Check the administrator's update and the list returned by the Admin API. */
import { z } from 'zod';

import { egressDomainsDataSchema, egressDomainsSchema } from '@opencrane/events-egress/domains';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Require a command id and leave the identity of the administrator to the API. */
export const egressDomainsCommandSchema = egressDomainsDataSchema.omit({ changedBy: true })
  .extend({ commandId: recordIdSchema });
/** Send the current domains and the sequence needed to update them. */
export const egressDomainsStateSchema = z.strictObject({
  domains: egressDomainsSchema, sequence: z.int().nonnegative(),
});
