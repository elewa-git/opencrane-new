/** @file Keep cleanup outcomes tied to their worker and scope. */

import { assert, it } from 'vitest';

import { parseEventByType } from '@opencrane/events/parse';

const cleanupRecorded = 'memory.cleanup_recorded';
const worker = 'opencrane-worker';
const workerPrincipal = 'system';
const memberPrincipal = 'human';
const personalMemory = 'person';
const completed = 'completed';
const cleanupUnavailable = 'unavailable';
const scopeId = 'a'.repeat(64);
const completion = {
  id: 'cleanup-root',
  commandId: 'cleanup-root',
  type: cleanupRecorded,
  source: worker,
  subject: `scope-${scopeId}`,
  silo: 'acme',
  time: '2026-10-12T00:00:00Z',
  principal: { kind: workerPrincipal, id: worker },
  correlation: {},
  data: {
    schemaVersion: 1,
    scopeId,
    scopeKind: personalMemory,
    ownerId: 'alice',
    changeId: 'forget-root',
    outcome: completed,
  },
};

function accepted()
{
  assert.isTrue(parseEventByType(completion).success);
}
it('accepts a cleanup completion without private text or keys', accepted);

function unavailable()
{
  const data = { ...completion.data, outcome: cleanupUnavailable, failureCode: 'retry_exhausted' };
  const failure = { ...completion, data };
  assert.isTrue(parseEventByType(failure).success);
  assert.isTrue(parseEventByType(completion).success);
}
it('accepts fixed unavailable evidence and keeps completed records readable', unavailable);

const invalid = [
  { ...completion, subject: 'scope-other' },
  { ...completion, principal: { kind: memberPrincipal, id: 'alice' } },
  { ...completion, source: 'opencrane-server' },
  { ...completion, data: { ...completion.data, outcome: cleanupUnavailable, failureCode: 'raw-error' } },
  { ...completion, data: { ...completion.data, text: 'Private text' } },
  { ...completion, data: { ...completion.data, keyId: `key:${scopeId}` } },
];

function refused(input: typeof invalid[number])
{
  assert.isFalse(parseEventByType(input).success);
}
it.each(invalid)('refuses invalid cleanup evidence %j', refused);
