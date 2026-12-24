import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { egressDestinationSchema } from './egress.ts';
import { event } from '@opencrane/events-definitions';

export const egressDomainsSchema = z.array(egressDestinationSchema.shape.host).max(100);
export const egressDomainsDataSchema = z.strictObject({
  domains: egressDomainsSchema,
  expectedSequence: z.int().nonnegative(),
  changedBy: recordIdSchema,
});
export const egressDomainsCommandSchema = egressDomainsDataSchema.omit({ changedBy: true })
  .extend({ commandId: recordIdSchema });
export const egressDomainsStateSchema = z.strictObject({
  domains: egressDomainsSchema, sequence: z.int().nonnegative(),
});
export const egressDomainsEvent = event('egress.domains_set', 'egress',
  'An admin set the organisation domain list; an empty list allows all domains.',
  egressDomainsDataSchema, { domains: ['example.com'], expectedSequence: 0, changedBy: 'owner' });

export function egressPolicySubject(silo: string) {
  return `egress-policy-${recordIdSchema.parse(silo)}`;
}
