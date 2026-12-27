/** @file Check an outbound HTTPS rule and name the failures a caller may report. */
/// <reference lib="dom" />
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Identify whose rule an administrator may change. */
export const EgressScope = {
  /** Apply to the whole organisation. */
  Silo: 'silo',
  /** Apply to a single member. */
  Person: 'person',
  /** Apply to a single assistant. */
  Assistant: 'assistant',
} as const;

/** Choose whether to grant or withdraw access to an exact destination. */
export const EgressAction = {
  /** Allow the subject to contact the destination. */
  Allow: 'allow',
  /** Withdraw the existing permission. */
  Revoke: 'revoke',
} as const;

/** Explain a transport failure without exposing the request, credentials or reply. */
export const RemoteRefusal = {
  /** The approved site had no addresses or a mix that included a private address. */
  UnsafeAddress: 'unsafe_address',
  /** The connection failed before the response could be verified. */
  Network: 'network_refused',
  /** The tool requires sign-in before publishing its catalogue. */
  DiscoverySignIn: 'discovery_sign_in',
  /** The caller cannot inspect this tool's catalogue. */
  DiscoveryDenied: 'discovery_denied',
  /** The current account cannot perform the requested operation. */
  Connection: 'connection_required',
  /** Following a redirect could send private data to a different destination. */
  Redirect: 'redirect_refused',
  /** The response did not meet the caller's protocol. */
  Protocol: 'protocol_refused',
  /** The response exceeded this operation's byte limit. */
  ResponseLimit: 'response_limit',
  /** The caller stopped waiting for an address. */
  DiscoveryTimeout: 'discovery_timeout',
} as const;

const invalidHost = '';
const maximumHostLength = 253;
const minimumLabels = 2;
const maximumPort = 65535;
const httpsPort = 443;
const internalSuffixes = ['localhost', 'local', 'internal', 'lan', 'home', 'svc',
  'test', 'invalid', 'example', 'onion', 'home.arpa'];

/** Read a host in the form used by the URL parser and refuse invalid input. */
function normaliseHost(host: string)
{
  if (/[^\p{L}\p{N}.-]/u.test(host))
    return invalidHost;
  try {
    const address = new URL(`https://${host}`);
    return address.hostname;
  } catch {
    return invalidHost;
  }
}

/** Exclude local and reserved names, including their subdomains. */
function isInternalHostname(host: string)
{
  for (const suffix of internalSuffixes) {
    if (host === suffix || host.endsWith(`.${suffix}`))
      return true;
  }
  return false;
}

/** Accept only public names that already use the spelling stored in a rule. */
function isPublicHostname(host: string)
{
  if (host.length > maximumHostLength || !/^[a-z0-9.-]+$/u.test(host))
    return false;
  if (normaliseHost(host) !== host)
    return false;
  const labels = host.split('.');
  const suffix = labels.at(-1) ?? invalidHost;
  if (labels.length < minimumLabels || !/[a-z]/u.test(suffix) || isInternalHostname(host))
    return false;
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
      return false;
  }
  return true;
}

const text = z.string();
const normalisedHost = text.transform(normaliseHost);
const storedHost = text.refine(isPublicHostname);
const integer = z.int();
const positivePort = integer.min(1);
const port = positivePort.max(maximumPort);
const sequence = integer.nonnegative();
const scopes = Object.values(EgressScope);
const actions = Object.values(EgressAction);

/** Prepare a public host and use the HTTPS port when the caller omits one. */
export const egressDestinationSchema = z.strictObject({
  host: normalisedHost.pipe(storedHost),
  port: port.default(httpsPort),
});

/** Bind the destination to the silo, person or assistant it applies to. */
export const egressRuleSchema = egressDestinationSchema.extend({
  scope: z.enum(scopes),
  subjectId: recordIdSchema,
});

/** Require the expected stream sequence when changing an exact rule. */
export const egressCommandSchema = egressRuleSchema.extend({
  commandId: recordIdSchema,
  expectedSequence: sequence,
  action: z.enum(actions),
});

/** Read a saved destination without applying defaults or rewriting its host. */
export const egressDestinationDataSchema = egressRuleSchema.extend({
  host: storedHost,
  port,
  expectedSequence: sequence,
  changedBy: recordIdSchema,
});

const example = {
  scope: EgressScope.Person,
  subjectId: 'alice',
  host: 'registry.npmjs.org',
  port: httpsPort,
  expectedSequence: 0,
  changedBy: 'owner',
};

/** Identify the saved grant for an exact HTTPS destination. */
export const egressDestinationAllowed = 'egress.destination_allowed';

/** Identify the removal of a previously granted HTTPS destination. */
export const egressDestinationRevoked = 'egress.destination_revoked';

/** Register the two changes to an exact destination rule. */
export const egressEvents = [
  event(egressDestinationAllowed, 'egress', 'An admin saved one exact HTTPS destination rule.',
    egressDestinationDataSchema, example),
  event(egressDestinationRevoked, 'egress', 'An admin revoked one exact HTTPS destination rule.',
    egressDestinationDataSchema, example),
];

/** Verify the recorded subject and human actor on a change to a destination. */
export function validEgressRuleEvent(record: EventEnvelope)
{
  if (record.type !== egressDestinationAllowed && record.type !== egressDestinationRevoked)
    return true;
  const parsed = egressDestinationDataSchema.safeParse(record.data);
  if (!parsed.success)
    return false;
  const data = parsed.data;
  return /^egress-grant-[a-f0-9]{64}-[a-f0-9]{64}$/u.test(record.subject) &&
    (data.scope !== EgressScope.Silo || data.subjectId === record.silo) &&
    record.principal?.kind === PrincipalKind.Human && record.principal.id === data.changedBy;
}
