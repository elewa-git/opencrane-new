import { assert, it } from 'vitest';

import {
  catalogueReference, catalogueReply,
} from '@opencrane/tools-catalogue-approval/reference';

// Pin the wire examples without importing any of the permitted operation names.
const operation = {
  Install: 'catalogue.install.v1',
  Refresh: 'catalogue.refresh.v1',
  Other: 'personal.check.v1',
} as const;
const method = {
  Discover: 'server/discover',
  List: 'tools/list',
  Call: 'tools/call',
} as const;

const registration = {
  requestId: '1d20ccbe-4d15-4367-a443-6ee95c94981d',
  silo: 'test',
  serverId: 'registered',
  registrationId: 'e9590379-7597-4168-8607-df84b6ed7b15',
  registrationSequence: 17,
};
const install = {
  ...registration,
  operation: operation.Install,
  method: method.Discover,
  policyRevision: 17,
};
const refresh = {
  ...registration,
  operation: operation.Refresh,
  method: method.List,
  policyRevision: 23,
};

function checkReferences()
{
  const requests = [
    install,
    { ...install, method: method.List },
    refresh,
    { ...refresh, method: method.Discover },
  ];
  for (const reference of requests)
  {
    const checked = catalogueReference.parse(reference);
    assert.deepEqual(checked, reference);
    for (const approved of [true, false])
    {
      const response = { ...reference, approved };
      assert.deepEqual(catalogueReply.parse(response), response);
      const echoed = catalogueReference.safeParse(response);
      assert.isFalse(echoed.success);
    }
    const missingDecision = catalogueReply.safeParse(reference);
    assert.isFalse(missingDecision.success);
  }
}
it('pins each catalogue request and the exact fields echoed for both decisions', checkReferences);

const invalidFields = [
  { requestId: 'not-a-nonce' },
  { operation: operation.Other },
  { method: method.Call },
  { method: 'resources/list' },
  { serverId: '*' },
  { silo: '' },
  { registrationId: 'https://example.test' },
  { registrationSequence: 0 },
  { registrationSequence: 2.5 },
  { policyRevision: 16 },
  { policyRevision: 17 },
  { operation: operation.Install },
  { agent: 'other' },
  { locator: 'https://example.test' },
  { address: 'example.test' },
  { cursor: 'next-page' },
  { arguments: {} },
  { credential: 'unexpected' },
  { headers: {} },
  { memberId: 'other' },
];

function refusesExtraFields()
{
  for (const override of invalidFields)
  {
    const reference = { ...refresh, ...override };
    const request = catalogueReference.safeParse(reference);
    const reply = catalogueReply.safeParse({ ...reference, approved: true });
    assert.isFalse(request.success);
    assert.isFalse(reply.success);
  }
}
it('rejects stale positions, other jobs and private fields in both directions', refusesExtraFields);

function requiresDecision()
{
  for (const approved of [null, 1, 'true', {}])
  {
    const reply = catalogueReply.safeParse({ ...refresh, approved });
    assert.isFalse(reply.success);
  }
}
it('requires a boolean decision on the reply', requiresDecision);
