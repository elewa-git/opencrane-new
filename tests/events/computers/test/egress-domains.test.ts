import { expect, it } from 'vitest';
import { parseEventByType } from '@opencrane/events/parse';

function acceptsOrganisationDomainSetting() {
  const saved = { id: 'domain-setting', commandId: 'domain-setting', subject: 'egress-policy-test',
    silo: 'test', type: 'egress.domains_set', source: 'opencrane-server',
    time: '2026-11-29T12:00:00.000Z', correlation: {},
    principal: { kind: 'human' as const, id: 'owner' },
    data: { domains: ['example.com'], expectedSequence: 0, changedBy: 'owner' } };
  expect(parseEventByType(saved).success).toBe(true);
  expect(parseEventByType({ ...saved, data: { ...saved.data, domains: [] } }).success).toBe(true);
  expect(parseEventByType({ ...saved, data: { ...saved.data, domains: ['*.com'] } }).success)
    .toBe(false);
  expect(parseEventByType({ ...saved, principal: { kind: 'human', id: 'other' } }).success)
    .toBe(false);
  expect(parseEventByType({ ...saved, subject: 'egress-policy-other' }).success).toBe(false);
}
it('accepts an optional organisation domain list with the saved admin identity',
  acceptsOrganisationDomainSetting);
