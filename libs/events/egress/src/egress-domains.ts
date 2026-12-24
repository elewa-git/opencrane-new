/** @file Check the organisation list of public websites and identify its stream. */
import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { egressDestinationSchema } from './egress.ts';
import { event } from '@opencrane/events-definitions';

/** Check each website against the same host rules as an exact destination. */
export const egressDomainsSchema = z.array(egressDestinationSchema.shape.host).max(100);
/** Record who changed the list and the last sequence the administrator saw. */
export const egressDomainsDataSchema = z.strictObject({
  domains: egressDomainsSchema,
  expectedSequence: z.int().nonnegative(),
  changedBy: recordIdSchema,
});
/** Require a command id and leave the identity of the administrator to the API. */
export const egressDomainsCommandSchema = egressDomainsDataSchema.omit({ changedBy: true })
  .extend({ commandId: recordIdSchema });
/** Send the current domains and the sequence needed to update them. */
export const egressDomainsStateSchema = z.strictObject({
  domains: egressDomainsSchema, sequence: z.int().nonnegative(),
});
/** Register a saved change to the organisation list of websites. */
export const egressDomainsEvent = event('egress.domains_set', 'egress',
  'An admin set the organisation domain list; an empty list allows all domains.',
  egressDomainsDataSchema, { domains: ['example.com'], expectedSequence: 0, changedBy: 'owner' });

/** Find the stream shared by readers and writers of this silo’s website list. */
export function egressPolicySubject(silo: string) {
  return `egress-policy-${recordIdSchema.parse(silo)}`;
}
