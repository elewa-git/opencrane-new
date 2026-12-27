/** @file Pin the catalogue labels shown for older records and failed remote checks. */
import assert from 'node:assert/strict';

import { it } from 'vitest';

import type { McpCatalogueRow } from '../src/mcp-catalogue.types.ts';
import { catalogueSource, fallbackServerName, serverVersion } from '../src/source.ts';
import { catalogueRowStatus, unavailableCatalogueStatus } from '../src/status.ts';

// Independent stored and displayed values protect compatibility across schema changes.
const Stored = {
  Remote: 'remote',
  Hosted: 'hosted',
  Rejected: 'rejected',
  Unrecognised: 'unrecognised-stage',
  ConnectionRequired: 'connection_required',
} as const;
const Display = {
  Catalogue: 'catalogue',
  RemoteUrl: 'remote_url',
  NeedsInput: 'needs_input',
  Failed: 'failed',
  Disabled: 'disabled',
  Unknown: 'unknown',
} as const;

const sample: McpCatalogueRow = {
  server_id: 'mcp-work_mail',
  source_kind: Stored.Remote,
  locator: 'https://mail.example.test:9400/office?view=private',
  catalogue_ref: null,
  server_name: null,
  server_version: null,
  tool_count: null,
  lifecycle: Stored.Rejected,
  rejection_reason: Stored.ConnectionRequired,
  changed_at: '2026-01-01T12:00:00Z',
  modes: null,
};

function identifiesRemote()
{
  const expected = {
    kind: Display.RemoteUrl, label: 'Remote URL', detail: 'mail.example.test:9400',
  };
  assert.deepEqual(catalogueSource(sample), expected);
  assert.equal(fallbackServerName(sample.server_id), 'Work Mail');
  assert.equal(serverVersion(sample), 'Version not provided');
}

function prefersRegisteredDetails()
{
  const entry = { ...sample, catalogue_ref: 'Office', server_version: '1.2' };
  const expected = { kind: Display.Catalogue, label: 'Catalogue', detail: 'Office' };
  assert.deepEqual(catalogueSource(entry), expected);
  assert.equal(serverVersion(entry), '1.2');
}

function explainsOlderRefusal()
{
  const expected = {
    kind: Display.NeedsInput, label: 'Needs input',
    detail: 'The server needs sign-in or more access before it can list tools.',
  };
  assert.deepEqual(catalogueRowStatus(sample), expected);
}

function ignoresRemoteReasonForImage()
{
  const locator = 'example.test/mail@sha256:' + 'a'.repeat(64);
  const image: McpCatalogueRow = { ...sample, source_kind: Stored.Hosted, locator };
  const expected = {
    kind: Display.Failed, label: 'Failed',
    detail: 'Validation failed; review before trying again',
  };
  assert.deepEqual(catalogueRowStatus(image), expected);
}

function identifiesOutdatedCheck()
{
  const expected = {
    kind: Display.Disabled, label: 'Unavailable', detail: 'No fresh tool catalogue check',
  };
  assert.deepEqual(unavailableCatalogueStatus(), expected);
}

function keepsUnknownStatus()
{
  const original = { ...sample, lifecycle: Stored.Unrecognised };
  const expected = {
    kind: Display.Unknown, label: 'Outcome unknown', detail: 'Check the server status',
  };
  assert.deepEqual(catalogueRowStatus(original), expected);
}

it('hides the path and query while keeping the remote port', identifiesRemote);
it('prefers the catalogue label and reported version', prefersRegisteredDetails);
it('retains the earlier sign-in or access message for remote servers', explainsOlderRefusal);
it('ignores remote refusal reasons on a hosted image', ignoresRemoteReasonForImage);
it('explains when the last tool list is out of date', identifiesOutdatedCheck);
it('shows an unknown status for an unfamiliar stage despite a saved reason', keepsUnknownStatus);
