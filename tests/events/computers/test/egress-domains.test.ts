/** @file Check saved website rules against their administrator and installation. */

import { assert, it } from 'vitest';

import { parseEventByType } from '@opencrane/events/parse';

const domainsSet = 'egress.domains_set';
const administrator = 'human';
const saved = {
  id: 'domain-setting',
  commandId: 'domain-setting',
  subject: 'egress-policy-test',
  silo: 'test',
  type: domainsSet,
  source: 'opencrane-server',
  time: '2026-11-29T12:00:00.000Z',
  correlation: {},
  principal: { kind: administrator, id: 'owner' },
  data: { domains: ['example.com'], expectedSequence: 0, changedBy: 'owner' },
};

function acceptsOrganisationDomainSetting()
{
  const cleared = { ...saved, data: { ...saved.data, domains: [] } };
  const wildcard = { ...saved, data: { ...saved.data, domains: ['*.com'] } };
  const changedWriter = { ...saved, principal: { kind: administrator, id: 'other' } };
  const otherInstallation = { ...saved, subject: 'egress-policy-other' };
  assert.isTrue(parseEventByType(saved).success);
  assert.isTrue(parseEventByType(cleared).success);
  assert.isFalse(parseEventByType(wildcard).success);
  assert.isFalse(parseEventByType(changedWriter).success);
  assert.isFalse(parseEventByType(otherInstallation).success);
}
it('accepts an optional organisation domain list with the saved admin identity',
  acceptsOrganisationDomainSetting);

const nonHumanWriters = ['agent', 'system'];

function rejectsNonHumanWriter(kind: string)
{
  const principal = { kind, id: saved.data.changedBy };
  const change = { ...saved, principal };
  assert.isFalse(parseEventByType(change).success);
}

it.each(nonHumanWriters)('rejects a website list saved by a matching %s ID', rejectsNonHumanWriter);

function rejectsMissingWriter()
{
  const change = { ...saved, principal: undefined };
  assert.isFalse(parseEventByType(change).success);
}

it('rejects a website change without a recorded author', rejectsMissingWriter);
