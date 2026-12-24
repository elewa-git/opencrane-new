/** @file Check an exact HTTPS destination before saving a rule or reading it back. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
/// <reference lib="dom" />
import { z } from 'zod';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { event } from '@opencrane/events-definitions';

const id = recordIdSchema;
const internalSuffixes = ['localhost', 'local', 'internal', 'lan', 'home', 'svc',
  'test', 'invalid', 'example', 'onion', 'home.arpa'];
/** Read a host in the form used by the URL parser and refuse invalid input. */
function normaliseHost(host: string) {
  if (/[^\p{L}\p{N}.-]/u.test(host)) return '';
  try {
    return new URL(`https://${host}`).hostname;
  } catch {
    return '';
  }
}
/** Exclude local and reserved names, including their subdomains. */
function isInternalHostname(host: string) {
  for (const suffix of internalSuffixes) {
    if (host === suffix || host.endsWith(`.${suffix}`)) return true;
  }
  return false;
}
/** Accept only public names that already use the spelling stored in a rule. */
function isPublicHostname(host: string) {
  if (host.length > 253 || !/^[a-z0-9.-]+$/u.test(host)) return false;
  if (normaliseHost(host) !== host) return false;
  const labels = host.split('.');
  const suffix = labels.at(-1) ?? '';
  if (labels.length < 2 || !/[a-z]/u.test(suffix) || isInternalHostname(host)) return false;
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label)) return false;
  }
  return true;
}
const storedHost = z.string().refine(isPublicHostname);
/** Prepare a public host and use the HTTPS port when the caller omits one. */
export const egressDestinationSchema = z.object({
  host: z.string().transform(normaliseHost).pipe(storedHost),
  port: z.int().min(1).max(65535).default(443),
}).strict();
/** Bind the destination to the silo, person or assistant it applies to. */
export const egressRuleSchema = egressDestinationSchema.extend({
  scope: z.enum(['silo', 'person', 'assistant']), subjectId: id,
});
/** Require the expected stream sequence when changing an exact rule. */
export const egressCommandSchema = egressRuleSchema.extend({
  commandId: id, expectedSequence: z.int().nonnegative(), action: z.enum(['allow', 'revoke']),
});
/** Read a saved destination without applying defaults or rewriting its host. */
export const egressDestinationDataSchema = egressRuleSchema.extend({
  host: storedHost, port: z.int().min(1).max(65535),
  expectedSequence: z.int().nonnegative(), changedBy: id,
});
/** Describe one destination and the subject it applies to after validation. */
export type EgressRule = z.infer<typeof egressRuleSchema>;
const example = { scope: 'person' as const, subjectId: 'alice', host: 'registry.npmjs.org',
  port: 443, expectedSequence: 0, changedBy: 'owner' };
/** Register the two changes to an exact destination rule. */
export const egressEvents = [
  event('egress.destination_allowed', 'egress', 'An admin saved one exact HTTPS destination rule.',
    egressDestinationDataSchema, example),
  event('egress.destination_revoked', 'egress', 'An admin revoked one exact HTTPS destination rule.',
    egressDestinationDataSchema, example),
];

/** Verify the recorded subject and human actor on a change to a destination. */
export function validEgressRuleEvent(record: EventEnvelope) {
  if (!['egress.destination_allowed', 'egress.destination_revoked'].includes(record.type)) {
    return true;
  }
  const parsed = egressDestinationDataSchema.safeParse(record.data);
  if (!parsed.success) return false;
  const data = parsed.data;
  return /^egress-grant-[a-f0-9]{64}-[a-f0-9]{64}$/u.test(record.subject) &&
    (data.scope !== 'silo' || data.subjectId === record.silo) &&
    record.principal?.kind === 'human' && record.principal.id === data.changedBy;
}
