/** @file Check which facts the tool register preserves across discovery, drift and replay. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { event, natsFixture } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { createLogger } from '@opencrane/observability';
import type { McpCatalogueRow } from '@opencrane/projections-tools-catalogue/types';

import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable } from '../src/tool-policy.ts';
import { mapMcpCatalogueRows, mcpCatalogue } from '../src/mcp-catalogue.ts';
import { ProjectionRunner } from '../src/runner.ts';
import { rebuildMcpCatalogueProjection } from '../src/rebuild.ts';
import { applyPublicationRecord } from '../src/publication-status.ts';
import { database } from './database.ts';

function exampleDigest(text: string)
{
  const digest = createHash('sha256');
  digest.update(text);
  return digest.digest('hex');
}

// Keep the saved event examples independent of the production schemas.
const Example = {
  Unchanged: 'unchanged',
  Remote: 'remote',
  Failed: 'failed',
  Timeout: 'discovery_timeout',
  Allow: 'allow',
  Block: 'block',
  Hosted: 'hosted',
} as const;

const checkedAt = '2026-10-10T12:00:00.000Z';
const expiresAt = '2026-10-10T12:05:00.000Z';
const definition = '{"inputSchema":{"type":"object"},"name":"read"}';
const revision = exampleDigest(definition);
const revisions = JSON.stringify([{ name: 'read', revision }]);
const schemaDigest = exampleDigest(revisions);
const emptyDigest = exampleDigest('[]');
const discovery = { serverId: 'fixture', toolCount: 1, schemaDigest,
  checkedAt, expiresAt, tools: [{ name: 'read', revision,
    reviewed: true, definition }] };
function record(type: string, data: EventPayload, id = type)
{
  return { ...event(id), type, subject: 'mcp-fixture', data };
}
function discovered()
{
  return applyToolPolicy(emptyToolPolicy(), record('mcp.server_discovered', discovery), 1);
}

function unexpectedQuery(): never
{
  throw new Error('Invalid discovery must be rejected before reading or writing the register');
}

const untouched = { query: unexpectedQuery };
const invalidDetails = [
  { label: 'missing version', serverInfo: { name: 'Fixture' } },
  { label: 'numeric version', serverInfo: { name: 'Fixture', version: 3 } },
  { label: 'list in place of details', serverInfo: [{ name: 'Fixture', version: '3' }] },
];

async function rejectsInvalidDetails(example: typeof invalidDetails[number])
{
  const data = { ...discovery, serverInfo: example.serverInfo };
  const capture = record('mcp.server_discovered', data);
  const applied = mcpCatalogue.apply(untouched, capture, 1);
  await assert.rejects(applied, z.ZodError);
}
it.each(invalidDetails)('refuses discovery with $label before querying', rejectsInvalidDetails);

async function rejectsWrongSubject()
{
  const capture = record('mcp.server_discovered', discovery);
  const wrong = { ...capture, subject: 'mcp-other' };
  const applied = mcpCatalogue.apply(untouched, wrong, 1);
  await assert.rejects(applied, { message: 'MCP subject mismatch' });
}
it('refuses discovery on another server’s stream before querying', rejectsWrongSubject);

function renewsEvidence()
{
  const before = discovered();
  const check = record('mcp.catalogue_checked', { serverId: 'fixture',
    schemaDigest: discovery.schemaDigest, checkedAt, expiresAt, outcome: Example.Unchanged });
  const after = applyToolPolicy(before, check, 2);
  const updated = expect(after);
  updated.toMatchObject({ sequence: 2, policyRevision: 1, checkedAt, expiresAt });
  assert.deepEqual(after.tools, before.tools);
  assert.strictEqual(after.catalogue, before.catalogue);
}
it('keeps the policy revision and choices when unchanged evidence is renewed', renewsEvidence);

function retainsSnapshots()
{
  const before = discovered();
  const catalogue = { ...discovery, schemaDigest: emptyDigest, toolCount: 0, tools: [] };
  const change = record('mcp.tools_changed', { serverId: 'fixture',
    previousSchemaDigest: discovery.schemaDigest, newSchemaDigest: catalogue.schemaDigest,
    catalogue });
  const after = applyToolPolicy(before, change, 2);
  assert.deepEqual(after.previousCatalogue, before.catalogue);
  assert.deepEqual(after.catalogue, catalogue);
  const updated = expect(after);
  updated.toMatchObject({ policyRevision: 2, published: false, tools: [] });
}
it('retains before and after definitions and blocks changed tools', retainsSnapshots);

async function rebuildsEvidence()
{
  const nats = await natsFixture();
  const storage = await database('pg');
  const logger = createLogger('catalogue-evidence', { level: 'silent' });
  try {
    const registration = record('mcp.server_registered', { serverId: 'fixture',
      kind: Example.Remote, locator: 'https://fixture.example.test', registeredBy: 'admin' });
    const serverInfo = { name: 'Fixture', version: '3.1' };
    const capture = record('mcp.server_discovered', { ...discovery, serverInfo });
    const catalogue = { ...discovery, schemaDigest: emptyDigest, toolCount: 0, tools: [] };
    const change = record('mcp.tools_changed', { serverId: 'fixture',
      previousSchemaDigest: discovery.schemaDigest, newSchemaDigest: catalogue.schemaDigest,
      catalogue });
    const admission = record('mcp.dispatch_admitted', { serverId: 'fixture',
      connectionId: 'installed', requestId: 'call-1', toolName: 'read',
      toolRevision: revision, schemaDigest, generation: 'instance-1' });
    const publication = record('mcp.server_published', { serverId: 'fixture',
      publishedBy: 'admin' });
    await nats.seed([registration, capture, change, admission, publication]);
    const runner = new ProjectionRunner(storage.db, nats.reader, logger);
    await runner.initialise(mcpCatalogue);
    await runner.run(mcpCatalogue);
    type SavedDetails = Pick<McpCatalogueRow,
      'policy' | 'server_name' | 'server_version' | 'tool_count'>;
    const details = 'SELECT policy, server_name, server_version, tool_count FROM mcp_catalogue';
    const before = await storage.db.query<SavedDetails>(details);
    const initialEntry = expect(before.rows[0]);
    initialEntry.toMatchObject({
      server_name: 'Fixture', server_version: '3.1', tool_count: 0,
    });
    const initialPolicy = expect(before.rows[0]?.policy);
    initialPolicy.toMatchObject({ checkedAt, expiresAt,
      catalogue: { ...discovery, schemaDigest: emptyDigest, toolCount: 0, tools: [] },
      previousCatalogue: discovery, sequence: 5, policyRevision: 5, published: false });
    await storage.reopen();
    await rebuildMcpCatalogueProjection(storage.db, nats.reader, logger, { verify: true });
    const rebuilt = await storage.db.query<SavedDetails>(details);
    assert.deepEqual(rebuilt.rows, before.rows);
    const registeredAgain = record('mcp.server_registered', registration.data, 'register-again');
    const capturedAgain = record('mcp.server_discovered', discovery, 'discover-again');
    const publishedAgain = record('mcp.server_published', publication.data, 'publish-again');
    await nats.seed([registeredAgain, capturedAgain, publishedAgain]);
    const restarted = new ProjectionRunner(storage.db, nats.reader, logger);
    await restarted.run(mcpCatalogue);
    const afterRestart = await storage.db.query<SavedDetails>(details);
    const restartedEntry = expect(afterRestart.rows[0]);
    restartedEntry.toMatchObject({
      server_name: null, server_version: null, tool_count: 1,
    });
    const restartedPolicy = expect(afterRestart.rows[0]?.policy);
    restartedPolicy.toMatchObject({ published: false,
      sequence: 8, catalogue: discovery });
    await rebuildMcpCatalogueProjection(storage.db, nats.reader, logger, { verify: true });
    const restored = await storage.db.query<SavedDetails>(details);
    assert.deepEqual(restored.rows, afterRestart.rows);
  } finally {
    await storage.close();
    await nats.close();
  }
}
it.skipIf(!process.env['PG_TEST_URL'])(
  'rebuilds exact snapshots and original expiry from NATS', rebuildsEvidence);

function failedEvidence()
{
  const published = { ...discovered(), published: true };
  assert.equal(isToolPolicyAvailable(published, Date.parse(expiresAt)), false);
  const failure = record('mcp.catalogue_checked', { serverId: 'fixture', outcome: Example.Failed,
    checkedAt, reason: Example.Timeout });
  const failed = applyToolPolicy(published, failure, 2);
  assert.equal(isToolPolicyAvailable(failed, Date.parse(checkedAt)), false);
}
it('refuses expired evidence and failed checks without a timer', failedEvidence);

function discoveryCannotReview()
{
  const capture = record('mcp.server_discovered', discovery);
  const mode = record('mcp.tool_mode_set', { serverId: 'fixture', toolName: 'read',
    connectionId: 'installed', toolRevision: revision, mode: Example.Allow, setBy: 'admin' });
  const captured = applyToolPolicy(emptyToolPolicy(), capture, 1);
  const changed = applyToolPolicy(captured, mode, 2);
  const choices = expect(changed.tools);
  choices.toMatchObject([{ reviewed: false, mode: Example.Block }]);
  assert.deepEqual(applyToolPolicy(emptyToolPolicy(), capture, 1).tools, changed.tools);
}
it('keeps discovery claims and legacy mode choices blocked during replay', discoveryCannotReview);

function retainsPolicyAfterAdmission()
{
  const before = discovered();
  const admission = record('mcp.dispatch_admitted', { serverId: 'fixture',
    connectionId: 'installed', requestId: 'call-1', toolName: 'read',
    toolRevision: revision, schemaDigest, generation: 'instance-1' });
  const after = applyToolPolicy(before, admission, 2);
  assert.deepEqual(after, { ...before, sequence: 2 });
}
it('advances the write position without changing tool policy after send admission',
  retainsPolicyAfterAdmission);

const LaterEvent = {
  Renewal: 'renewal',
  Discovery: 'discovery',
  Registration: 'registration',
} as const;
const laterEvents = Object.values(LaterEvent);

function retainsDriftHold(laterEvent: typeof laterEvents[number])
{
  const before = discovered();
  const change = record('mcp.tools_changed', { serverId: 'fixture',
    previousSchemaDigest: schemaDigest, newSchemaDigest: schemaDigest, catalogue: discovery });
  let held = applyToolPolicy(before, change, 2);
  let later: ReturnType<typeof record>;
  if (laterEvent === LaterEvent.Renewal)
  {
    later = record('mcp.catalogue_checked', { serverId: 'fixture', outcome: Example.Unchanged,
      schemaDigest, checkedAt, expiresAt });
  }
  else if (laterEvent === LaterEvent.Discovery)
  {
    later = record('mcp.server_discovered', discovery);
  }
  else
  {
    later = record('mcp.server_registered', { serverId: 'fixture', kind: Example.Remote,
      locator: 'https://fixture.example.test', registeredBy: 'admin' });
  }
  held = applyToolPolicy(held, later, 3);
  const publication = record('mcp.server_published', { serverId: 'fixture',
    publishedBy: 'admin' });
  const published = applyToolPolicy(held, publication, 4);
  assert.equal(published.published, false);
  assert.equal(isToolPolicyAvailable(published, Date.parse(checkedAt)), false);
}
it.each(laterEvents)('keeps drift held after %s and a late publication', retainsDriftHold);

function refusesPublishedDriftHold()
{
  const fresh = { ...discovered(), published: true };
  assert.equal(isToolPolicyAvailable(fresh, Date.parse(checkedAt)), true);
  const held = { ...fresh, driftHeld: true };
  assert.equal(isToolPolicyAvailable(held, Date.parse(checkedAt)), false);
}
it('refuses an otherwise fresh published policy with a drift hold', refusesPublishedDriftHold);

async function storesOnlySafeRegistrationFields()
{
  const registration = record('mcp.server_registered', {
    serverId: 'fixture', kind: Example.Hosted, registeredBy: 'admin',
    locator: `ghcr.io/elewa/fixture@sha256:${'a'.repeat(64)}`,
    installation: { attemptId: 1, platform: 'linux/amd64',
      upstream: { host: 'api.github.com', port: 443 } },
  });

  const storage = await database('pglite');
  try
  {
    await mcpCatalogue.create(storage.db);
    await applyPublicationRecord(storage.db, 'mcp_publication_records', registration, 1);
    const saved = await storage.db.query<{ data: z.core.util.JSONType }>(
      'SELECT data FROM mcp_publication_records',
    );
    assert.deepEqual(saved.rows, [{ data: { serverId: 'fixture', kind: Example.Hosted } }]);
  }
  finally
  {
    await storage.close();
  }
}
it('does not copy a hosted registration locator or payload into publication records',
  storesOnlySafeRegistrationFields);

// Treat displayed text and saved names as independent examples of the register contract.
const ServerSource = {
  Catalogue: 'catalogue',
  Remote: 'remote_url',
  Package: 'package',
} as const;
const Stage = {
  Registered: 'registered',
  Discovered: 'discovered',
  Published: 'published',
  Unpublished: 'unpublished',
  ToolsChanged: 'tools_changed',
  Rejected: 'rejected',
  Unrecognised: 'newer_state',
} as const;
const State = {
  Ready: 'ready',
  Checking: 'checking',
  NeedsInput: 'needs_input',
  Disabled: 'disabled',
  Unknown: 'unknown',
} as const;
const catalogueReference = 'dictionary';
const changed = '10 Oct 2026, 12:00';
const registerRow: McpCatalogueRow = {
  server_id: 'mcp-example_remote', source_kind: Example.Remote,
  locator: 'https://example.test:8443/private-path?internal=1',
  catalogue_ref: null, server_name: null, server_version: null, tool_count: null,
  lifecycle: Stage.Registered, changed_at: checkedAt, modes: null,
};

function identifyServerSource()
{
  const fromCatalogue = { ...registerRow, catalogue_ref: catalogueReference };
  const locator = 'registry.example.test/tool@sha256:' + '0123456789abcdef'.repeat(4);
  const image = { ...registerRow, source_kind: Example.Hosted, locator };
  const [entry, remote, hosted] = mapMcpCatalogueRows([fromCatalogue, registerRow, image]);
  assert.deepEqual(entry?.source,
    { kind: ServerSource.Catalogue, label: 'Catalogue', detail: catalogueReference });
  assert.equal(remote?.name, 'Example Remote');
  assert.deepEqual(remote?.source,
    { kind: ServerSource.Remote, label: 'Remote URL', detail: 'example.test:8443' });
  assert.equal(remote?.version, 'Version not provided');
  assert.deepEqual(hosted?.source, {
    kind: ServerSource.Package, label: 'Package',
    detail: 'registry.example.test/tool@sha256:0123456789ab…',
  });
  assert.equal(hosted?.version, 'Digest 0123456789ab');
}

it('hides remote paths and shows only a short image digest in the register', identifyServerSource);

const reports = [
  { lifecycle: Stage.Registered, kind: State.Checking,
    label: 'Applying / checking', detail: 'Validating server…' },
  { lifecycle: Stage.Discovered, kind: State.NeedsInput,
    label: 'Needs input', detail: 'Pending review' },
  { lifecycle: Stage.ToolsChanged, kind: State.NeedsInput,
    label: 'Needs input', detail: 'Pending review · tools changed' },
  { lifecycle: Stage.Rejected, kind: Example.Failed,
    label: 'Failed', detail: 'Validation failed; review before trying again' },
  { lifecycle: Stage.Published, kind: State.Disabled,
    label: 'Unavailable', detail: 'No fresh tool catalogue check' },
  { lifecycle: Stage.Unpublished, kind: State.Disabled,
    label: 'Disabled', detail: 'Unpublished ' + changed },
  { lifecycle: Stage.Unrecognised, kind: State.Unknown,
    label: 'Outcome unknown', detail: 'Check the server status' },
];

function reportStage(report: typeof reports[number])
{
  const { lifecycle, kind, label, detail } = report;
  const sample = { ...registerRow, lifecycle };
  const [entry] = mapMcpCatalogueRows([sample]);
  assert.deepEqual(entry?.status, { kind, label, detail });
}

it.each(reports)('reports the exact register status for $lifecycle', reportStage);

function reportCurrentPublication()
{
  vi.useFakeTimers();
  try
  {
    vi.setSystemTime(checkedAt);
    const publication = record('mcp.server_published', { serverId: 'fixture', publishedBy: 'admin' });
    const policy = applyToolPolicy(discovered(), publication, 2);
    const row = { ...registerRow, server_id: 'fixture', lifecycle: Stage.Published, policy };
    const [entry] = mapMcpCatalogueRows([row]);
    const ready = { kind: State.Ready, label: 'Ready', detail: 'Published ' + changed };
    assert.deepEqual(entry?.status, ready);
  }
  finally
  {
    vi.useRealTimers();
  }
}

it('shows the UTC publication time for a fresh and available policy', reportCurrentPublication);

async function recordStages()
{
  const storage = await database('pg');
  try
  {
    await mcpCatalogue.create(storage.db);
    const serverId = 'fixture';
    const registration = { serverId, kind: Example.Remote, locator: 'https://fixture.example.test',
      registeredBy: 'admin' };
    const change = { serverId, previousSchemaDigest: schemaDigest, newSchemaDigest: emptyDigest };
    const steps = [
      { event: record('mcp.server_registered', registration), stage: Stage.Registered },
      { event: record('mcp.server_discovered', discovery), stage: Stage.Discovered },
      { event: record('mcp.server_published', { serverId, publishedBy: 'admin' }),
        stage: Stage.Published },
      { event: record('mcp.server_unpublished', { serverId, unpublishedBy: 'admin' }),
        stage: Stage.Unpublished },
      { event: record('mcp.tools_changed', change), stage: Stage.ToolsChanged },
      { event: record('mcp.server_rejected', { serverId, reason: Example.Timeout }),
        stage: Stage.Rejected },
      { event: record('mcp.server_registered', registration), stage: Stage.Registered },
    ];
    let position = 0;
    for (const step of steps)
    {
      position += 1;
      await mcpCatalogue.apply(storage.db, step.event, position);
      const saved = await storage.db.query<Pick<McpCatalogueRow, 'lifecycle'>>(
        'SELECT lifecycle FROM mcp_catalogue');
      assert.equal(saved.rows[0]?.lifecycle, step.stage);
    }
  }
  finally
  {
    await storage.close();
  }
}

it('keeps all saved lifecycle names through re-registration', recordStages);
