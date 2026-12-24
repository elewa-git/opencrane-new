/** @file Exercise public destinations and the names that must stay local. */
import { assert, it } from 'vitest';
import { egressDestinationSchema, egressDestinationDataSchema } from '../src/egress.ts';

const internalSuffixes = [
  'localhost', 'local', 'internal', 'lan', 'home', 'svc',
  'test', 'invalid', 'example', 'onion', 'home.arpa',
];
const internalHosts: string[] = [];
for (const suffix of internalSuffixes) {
  internalHosts.push(suffix, `router.${suffix}`, `child.router.${suffix}`);
}
const person = 'person';

function refusesInternalHost(host: string)
{
  const destination = { host, port: 443 };
  const lowerCase = egressDestinationSchema.safeParse(destination);
  assert.isFalse(lowerCase.success, host);
  const uppercase = { ...destination, host: host.toUpperCase() };
  const upperCase = egressDestinationSchema.safeParse(uppercase);
  assert.isFalse(upperCase.success, host);
  const stored = { ...destination, scope: person, subjectId: 'alice',
    changedBy: 'owner', expectedSequence: 0 };
  const replay = egressDestinationDataSchema.safeParse(stored);
  assert.isFalse(replay.success, host);
}
it.each(internalHosts)('refuses the reserved internal hostname %s', refusesInternalHost);

const publicHosts = ['home.arpa.com', 'nothome.arpa', 'routerhome.arpa',
  'localhost.com', 'local.com', 'internal.com', 'lan.com', 'home.com', 'svc.com',
  'test.com', 'invalid.com', 'example.com', 'onion.com'];
function allowsOtherSuffixes(host: string)
{
  const destination = { host, port: 443 };
  const checked = egressDestinationSchema.parse(destination);
  assert.deepEqual(checked, destination);
}
it.each(publicHosts)('accepts %s when the reserved suffix is not a whole name',
  allowsOtherSuffixes);
