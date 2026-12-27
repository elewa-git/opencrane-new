/** @file Check a profile against the reviewed installation and the latest reported catalogue. */
import assert from 'node:assert/strict';
import { afterEach, it, vi } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import { emptyToolPolicy } from '@opencrane/projections-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import * as review from '@opencrane/tools-review/choices';

import { connectionEndpointDigest, connectionServer } from '../src/server.ts';

const Recorded = {
  Remote: 'remote',
  Personal: 'personal',
  Company: 'company',
  Registration: 'mcp.server_registered',
  Discovery: 'mcp.server_discovered',
  Change: 'mcp.tools_changed',
  Inspection: 'mcp.catalogue_checked',
  Unchanged: 'unchanged',
} as const;

const silo = 'test';
const serverId = 'server';
const subject = 'mcp-server';
const connectionId = 'installed';
const locator = 'https://mcp.example.test/mcp';
const addressDigest = '5cc03918bfc916b9c299daf1f8da7a240a64fa6278ab6567b6dff726f587bf63';
const schemaDigest = 'a'.repeat(64);
const checkedAt = '2026-10-10T12:00:00.000Z';
const expiresAt = '2026-10-10T12:05:00.000Z';
const details = { serverId, kind: Recorded.Remote, locator, registeredBy: 'admin' };
const registration = envelope(silo, subject, Recorded.Registration, details);
const first = { event: registration, sequence: 1 };
const rows = [first];

/** Separate the saved approval from each reader check so a projection refusal cannot hide a gap. */
function supplyReview(overrides: Partial<ToolPolicy> = {})
{
  const current = {
    ...emptyToolPolicy(),
    serverId,
    connectionId,
    accountMode: Recorded.Personal,
    published: true,
    sequence: 7,
    policyRevision: 6,
    reviewRevision: 3,
    expiresAt,
    ...overrides,
  };
  const reader = vi.spyOn(review, 'toolPolicyFromRows');
  reader.mockReturnValue(current);
}

/** Remove the supplied publication before the next example. */
function restore()
{
  vi.restoreAllMocks();
}
afterEach(restore);

it('keeps the exact registration, policy, stream position and expiry', function positions()
{
  supplyReview();
  const status = connectionServer(rows, connectionId);
  const expected = {
    available: true,
    endpointDigest: addressDigest,
    sequence: 7,
    policyRevision: 6,
    registrationRevision: 1,
    connectionId,
    expiresAt: Date.parse(expiresAt),
  };
  assert.deepEqual(status, expected);
  assert.equal(connectionEndpointDigest(undefined), undefined);
});

/** Each replacement is new enough to invalidate the earlier review. */
function refuseReplacement(event: StoredEvent['event'])
{
  const newer = { event, sequence: 3 };
  const changes = [...rows, newer];
  const status = connectionServer(changes, connectionId);
  assert.equal(status.available, false);
}

it('requires review after registration, discovery and tool changes', function laterReview()
{
  supplyReview();
  const catalogue = { serverId, toolCount: 2, schemaDigest };
  const discovery = envelope(silo, subject, Recorded.Discovery, catalogue);
  const change = { serverId, previousSchemaDigest: schemaDigest, newSchemaDigest: 'b'.repeat(64) };
  const changed = envelope(silo, subject, Recorded.Change, change);
  refuseReplacement(registration);
  refuseReplacement(discovery);
  refuseReplacement(changed);
});

it('does not treat a successful unchanged inspection as a new catalogue', function unchanged()
{
  supplyReview();
  const evidence = { serverId, outcome: Recorded.Unchanged, schemaDigest, checkedAt, expiresAt };
  const inspection = envelope(silo, subject, Recorded.Inspection, evidence);
  const inspected = { event: inspection, sequence: 5 };
  const history = [...rows, inspected];
  const status = connectionServer(history, connectionId);
  assert.equal(status.available, true);
});

it('only accepts a company profile with the matching explicit account mode', function company()
{
  const policy = { accountMode: Recorded.Company };
  supplyReview(policy);
  const personal = connectionServer(rows, connectionId);
  const shared = connectionServer(rows, connectionId, Recorded.Company);
  assert.equal(personal.available, false);
  assert.equal(shared.available, true);
});

it('cannot select a different installation on the same tool server', function different()
{
  supplyReview();
  const otherInstallation = 'another-connection';
  const status = connectionServer(rows, otherInstallation);
  assert.equal(status.available, false);
});
