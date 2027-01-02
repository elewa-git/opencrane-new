/** @file Check the organisation list of public websites and identify its stream. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { recordIdSchema } from '@opencrane/events-fields/ids';

import { egressDestinationSchema } from './egress.ts';

const maximumDomains = 100;
const hosts = z.array(egressDestinationSchema.shape.host);
const integer = z.int();

/** Check each website against the same host rules as an exact destination. */
export const egressDomainsSchema = hosts.max(maximumDomains);

/** Record who changed the list and the last sequence the administrator saw. */
export const egressDomainsDataSchema = z.strictObject({
  domains: egressDomainsSchema,
  expectedSequence: integer.nonnegative(),
  changedBy: recordIdSchema,
});

const example = { domains: ['example.com'], expectedSequence: 0, changedBy: 'owner' };

/** Register a saved change to the organisation list of websites. */
export const egressDomainsEvent = event(
  'egress.domains_set', 'egress',
  'An admin set the organisation domain list; an empty list allows all domains.',
  egressDomainsDataSchema,
  example,
);

/** Find the stream shared by readers and writers of this silo’s website list. */
export function egressPolicySubject(silo: string)
{
  return `egress-policy-${recordIdSchema.parse(silo)}`;
}

/** Bind a domain policy change to its silo and the member who made it. */
export function validDomainPolicyEvent(record: EventEnvelope)
{
  if (record.type !== egressDomainsEvent.type)
    return true;
  const parsed = egressDomainsDataSchema.safeParse(record.data);
  if (!parsed.success)
    return false;
  return record.subject === egressPolicySubject(record.silo) &&
    record.principal?.kind === PrincipalKind.Human && record.principal.id === parsed.data.changedBy;
}
