/** @file Keep the integration register distinct from a refusal or an incomplete server reply. */

import { assert, it } from 'vitest';
import {
  integrationRowSchema, integrationsRefusalSchema, integrationsResponseSchema,
} from '../src/integrations.ts';

const wire = {
  remote: 'remote_url',
  catalogue: 'catalogue',
  hosted: 'package',
  awaitingReview: 'needs_input',
  rejected: 'refused',
  missingSession: 'no_session',
  anotherSilo: 'wrong_silo',
  adminOnly: 'admin_required',
  required: 'Owner or Admin',
} as const;
const source = { kind: wire.remote, label: 'Remote URL', detail: 'calendar.example.test' };
const status = { kind: wire.awaitingReview, label: 'Needs input', detail: 'Pending review' };
const server = {
  serverId: 'calendar', name: 'Calendar', source, version: '1.0', accountModel: 'Personal',
  toolsAllowed: 0, toolsTotal: null, status,
};
const loadedAt = '2026-10-01T12:40:00+03:00';

function checkedSources(): void
{
  for (const kind of [wire.remote, wire.catalogue, wire.hosted]) {
    const row = { ...server, source: { ...source, kind } };
    const list = { loadedAt, rows: [row] };
    const result = integrationsResponseSchema.parse(list);
    assert.deepEqual(result, list);
  }
}

function knownAndUnreadCounts(): void
{
  const empty = { ...server, toolsTotal: 0, status: { ...status, safeToRetry: false } };
  const unread = integrationRowSchema.parse(server);
  const known = integrationRowSchema.parse(empty);
  assert.isNull(unread.toolsTotal);
  assert.strictEqual(known.toolsTotal, 0);
  assert.isFalse(known.status.safeToRetry);
}

function invalidReads(): void
{
  const badTime = { rows: [server], loadedAt: 'Tuesday' };
  const invalidTime = integrationsResponseSchema.safeParse(badTime);
  assert.isFalse(invalidTime.success);
  const malformed = [
    { ...server, toolsAllowed: -1 },
    { ...server, toolsTotal: 1.25 },
    { ...server, name: '' },
    { ...server, status: { ...status, safeToRetry: 'yes' } },
    { ...server, source: { ...source, privateDetails: true } },
    { ...server, privateDetails: true },
  ];
  for (const row of malformed) {
    const result = integrationRowSchema.safeParse(row);
    assert.isFalse(result.success);
  }
}

function refusalWithoutRows(): void
{
  for (const reason of [wire.missingSession, wire.anotherSilo, wire.adminOnly]) {
    const refusal = { status: wire.rejected, reason };
    const result = integrationsRefusalSchema.parse(refusal);
    assert.deepEqual(result, refusal);
  }
  const denied = { status: wire.rejected, reason: wire.adminOnly, requiredRole: wire.required };
  const refusal = integrationsRefusalSchema.parse(denied);
  assert.deepEqual(refusal, denied);
  const exposed = { ...denied, rows: [server] };
  const result = integrationsRefusalSchema.safeParse(exposed);
  assert.isFalse(result.success);
}

it('accepts all saved sources and a read time with a time zone', checkedSources);
it('distinguishes an unread tool list from a confirmed zero', knownAndUnreadCounts);
it('rejects incomplete or unexpected data before displaying a list', invalidReads);
it('accepts only the checked refusal fields and keeps private rows out', refusalWithoutRows);
