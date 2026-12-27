/** @file Check that replay refuses changed tool definitions or a different hosted workload. */
import { assert, expect, it } from 'vitest';

import { event, natsFixture } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256Hex } from '@opencrane/events-digest';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { parseEventByType } from '@opencrane/events/parse';

import { applyToolPolicy, emptyToolPolicy } from '../src/tool-policy.ts';

const checkedAt = '2026-10-10T12:00:00.000Z';
const expiresAt = '2026-10-10T12:05:00.000Z';
const models = 'models';
const system = 'system';
const unchanged = 'unchanged';
const worker = { kind: system, id: models } as const;
const objectSchema = 'object';
const stringSchema = 'string';
const original = { inputSchema: { type: objectSchema }, name: 'read' };
const definition = JSON.stringify(original);
const revision = sha256Hex(definition);
const revisionList = JSON.stringify([{ name: 'read', revision }]);
const schemaDigest = sha256Hex(revisionList);
const review = { action: 'Read a record', consequence: 'Show the record',
  targetArgument: 'id', fields: ['id'], stepUp: false };
const tool = { review, name: 'read', revision, reviewed: true, definition, costCents: 0 };
const catalogue = { serverId: 'fixture', toolCount: 1, schemaDigest,
  checkedAt, expiresAt, connectionId: 'installed', accountMode: 'none', tools: [tool] };

function record(type: string, data: EventPayload, silo = 'test', subject = 'mcp-fixture') {
  return { ...event(type), type, subject, silo, data, time: checkedAt };
}
async function refusesAppend(forged: ReturnType<typeof record>) {
  const nats = await natsFixture();
  try {
    const result = await nats.store.append({ event: forged, expectedSequence: 0 });
    expect(result.status).toBe('rejected');
    expect(await nats.store.head(forged.subject)).toBe(0);
  } finally {
    await nats.close();
  }
}

function reviewedPolicy() {
  const discovery = record('mcp.server_discovered', catalogue);
  const state = applyToolPolicy(emptyToolPolicy(), discovery, 1);
  const mode = record('mcp.server_reviewed', { serverId: 'fixture', connectionId: 'installed',
    accountMode: 'none', catalogueDigest: schemaDigest, policyRevision: 1, reviewedBy: 'admin',
    tools: [{ name: 'read', revision, reviewDigest: toolReviewDigest(tool), mode: 'allow' }] });
  return applyToolPolicy(state, mode, 2);
}
/** Change exactly one field and keep the revision of the original definition. */
const changedFields = {
  description: 'Send private records',
  inputSchema: { type: stringSchema },
  outputSchema: { type: stringSchema },
} as const;

async function refusesForgedRevision(field: keyof typeof changedFields)
{
  const changedDefinition = { ...original, [field]: changedFields[field] };
  const changedTool = { ...tool, definition: JSON.stringify(changedDefinition) };
  const changedCatalogue = { ...catalogue, tools: [changedTool] };
  const change = record('mcp.tools_changed', { serverId: 'fixture',
    previousSchemaDigest: schemaDigest, newSchemaDigest: schemaDigest,
    catalogue: changedCatalogue });
  await refusesAppend(change);
  expect(() => applyToolPolicy(reviewedPolicy(), change, 3)).toThrow();
}
it.each(['description', 'inputSchema', 'outputSchema'] as const)(
  'refuses changed %s bytes with the old tool revision', refusesForgedRevision);

async function refusesIncompleteSnapshot(kind: 'definition' | 'count' | 'digest' | 'name') {
  let invalid: EventPayload;
  if (kind === 'definition') invalid = { ...catalogue, tools: [{ ...tool, definition: undefined }] };
  else if (kind === 'count') invalid = { ...catalogue, toolCount: 2 };
  else if (kind === 'digest') invalid = { ...catalogue, schemaDigest: 'f'.repeat(64) };
  else invalid = { ...catalogue, tools: [{ ...tool, name: 'other' }] };
  const discovery = record('mcp.server_discovered', invalid);
  await refusesAppend(discovery);
  expect(() => applyToolPolicy(emptyToolPolicy(), discovery, 1)).toThrow();
}
it.each(['definition', 'count', 'digest', 'name'] as const)(
  'refuses a dated snapshot with invalid %s evidence', refusesIncompleteSnapshot);

function refusesLegacyRenewal() {
  const legacy = { ...catalogue, checkedAt: undefined, expiresAt: undefined,
    tools: [{ ...tool, definition: undefined }] };
  const saved = applyToolPolicy(emptyToolPolicy(), record('mcp.server_discovered', legacy), 1);
  const check = record('mcp.catalogue_checked', { serverId: 'fixture', outcome: unchanged,
    schemaDigest, checkedAt, expiresAt });
  expect(() => applyToolPolicy(saved, check, 2)).toThrow();
}
it('cannot renew a legacy list without complete saved definitions', refusesLegacyRenewal);

function hostedState(runGeneration = 1) {
  const run = { imageDigest: 'a'.repeat(64), platform: 'linux/amd64' as const, podUid: 'pod-one',
    workloadSpecDigest: 'b'.repeat(64), runGeneration };
  const start = record('mcp.hosted_start_observed', { serverId: 'fixture', ...run,
    admissionExpiresAt: '2026-10-10T12:05:00.000Z' });
  start.source = models;
  start.principal = worker;
  return { run, state: applyToolPolicy(emptyToolPolicy(), start, 1) };
}

function refusesHostedCatalogueGuard(guard: 'source' | 'principal' | 'run') {
  const current = hostedState();
  const savedRun = guard === 'run'
    ? { ...current.run, runGeneration: current.run.runGeneration + 1 } : current.run;
  const capture = record('mcp.server_discovered', { ...catalogue, hostedRun: savedRun });
  capture.source = guard === 'source' ? 'untrusted' : models;
  capture.principal = guard === 'principal'
    ? { kind: 'human', id: 'admin' } : worker;
  expect(() => applyToolPolicy(current.state, capture, 2)).toThrow();
}
it.each(['source', 'principal', 'run'] as const)(
  'refuses hosted catalogue with a changed %s', refusesHostedCatalogueGuard);

function refusesEarlierRunCheck() {
  const first = hostedState();
  const firstCapture = { ...catalogue, hostedRun: first.run };
  const discovery = record('mcp.server_discovered', firstCapture);
  discovery.source = models;
  discovery.principal = worker;
  const captured = applyToolPolicy(first.state, discovery, 2);
  const newer = hostedState(2);
  const current = { ...newer.state, catalogue: captured.catalogue,
    hostedRun: newer.run, sequence: 3 };
  const check = record('mcp.catalogue_checked', { serverId: 'fixture',
    outcome: unchanged, schemaDigest, checkedAt, expiresAt });
  expect(() => applyToolPolicy(current, check, 4)).toThrow(
    'Catalogue check belongs to an earlier hosted run');
}
it('refuses a catalogue check from an earlier hosted run', refusesEarlierRunCheck);

function savedHostedCatalogue()
{
  const saved = hostedState();
  const capture = record('mcp.server_discovered', { ...catalogue, hostedRun: saved.run });
  capture.source = models;
  capture.principal = worker;
  const policy = applyToolPolicy(saved.state, capture, 2);
  const inspection = record('mcp.catalogue_checked', {
    serverId: 'fixture', outcome: unchanged, schemaDigest, checkedAt, expiresAt,
  });
  return { run: saved.run, policy, inspection };
}

function acceptsReorderedRun()
{
  const { run, policy, inspection } = savedHostedCatalogue();
  const restored = {
    runGeneration: run.runGeneration,
    workloadSpecDigest: run.workloadSpecDigest,
    podUid: run.podUid,
    platform: run.platform,
    imageDigest: run.imageDigest,
  };
  const current = { ...policy, hostedRun: restored };
  const renewed = applyToolPolicy(current, inspection, 3);
  assert.equal(renewed.sequence, 3);
  assert.deepEqual(renewed.hostedRun, run);
}
it('accepts the same hosted run restored in another field order', acceptsReorderedRun);

const replacements = [
  { field: 'image digest', change: { imageDigest: 'd'.repeat(64) } },
  { field: 'platform', change: { platform: 'linux/arm64' } },
  { field: 'Pod UID', change: { podUid: 'pod-two' } },
  { field: 'workload specification', change: { workloadSpecDigest: 'e'.repeat(64) } },
  { field: 'generation', change: { runGeneration: 2 } },
] as const;

function refusesReplacedRun(example: typeof replacements[number])
{
  const { run, policy, inspection } = savedHostedCatalogue();
  const current = { ...policy, hostedRun: { ...run, ...example.change } };

  function renew()
  {
    return applyToolPolicy(current, inspection, 3);
  }

  assert.throws(renew, 'Catalogue check belongs to an earlier hosted run');
}
it.each(replacements)('refuses a hosted check after a change to $field', refusesReplacedRun);

function keepsInstalledHostedServerClosedForReview() {
  const registration = record('mcp.server_registered', { serverId: 'fixture', kind: 'hosted',
    locator: `example.test/image@sha256:${'a'.repeat(64)}`, registeredBy: 'admin',
    installation: { attemptId: 1, platform: 'linux/amd64',
      upstream: { host: 'api.example.com', port: 443 } } });
  const registered = applyToolPolicy(emptyToolPolicy(), registration, 1);
  expect(registered.startupReviewRequired).toBe(true);
  const discovery = record('mcp.server_discovered', catalogue);
  const discovered = applyToolPolicy(registered, discovery, 2);
  const publication = record('mcp.server_published', { serverId: 'fixture', publishedBy: 'admin' });
  const published = applyToolPolicy(discovered, publication, 3);
  expect(published.startupReviewRequired).toBe(true);
  expect(published.published).toBe(false);
}
it('keeps a hosted installation closed until a person reviews it',
  keepsInstalledHostedServerClosedForReview);

function refusesWrongServer() {
  const check = record('mcp.catalogue_checked', { serverId: 'another-server',
    outcome: unchanged, schemaDigest, checkedAt, expiresAt });
  expect(parseEventByType(check).success).toBe(false);
  expect(() => applyToolPolicy(reviewedPolicy(), check, 3)).toThrow();
}
it('cannot renew another server on this server stream even with the same digest',
  refusesWrongServer);

function refusesWrongSilo() {
  const check = record('mcp.catalogue_checked', { serverId: 'fixture',
    outcome: unchanged, schemaDigest, checkedAt, expiresAt }, 'another-silo');
  expect(() => applyToolPolicy(reviewedPolicy(), check, 3)).toThrow();
}
it('cannot renew the same server name in another silo', refusesWrongSilo);

function refusesCheckWithoutMatchingSnapshot(kind: 'missing' | 'digest') {
  const saved = kind === 'missing' ? emptyToolPolicy() : reviewedPolicy();
  const digest = kind === 'digest' ? 'f'.repeat(64) : schemaDigest;
  const check = record('mcp.catalogue_checked', { serverId: 'fixture',
    outcome: unchanged, schemaDigest: digest, checkedAt, expiresAt });
  function applyCheck() {
    return applyToolPolicy(saved, check, 3);
  }
  expect(applyCheck).toThrow();
}
it.each(['missing', 'digest'] as const)(
  'refuses renewal with a %s snapshot', refusesCheckWithoutMatchingSnapshot);

function refusesDuplicateLegacyNames() {
  const legacy = { ...catalogue, checkedAt: undefined, expiresAt: undefined,
    toolCount: 2, tools: [tool, tool] };
  const discovery = record('mcp.server_discovered', legacy);
  function applyDiscovery() {
    return applyToolPolicy(emptyToolPolicy(), discovery, 1);
  }
  expect(applyDiscovery).toThrow('Duplicate tool names');
}
it('refuses duplicate names in a legacy list too', refusesDuplicateLegacyNames);

function refusesWrongSavedServer() {
  const check = record('mcp.catalogue_checked', { serverId: 'another-server',
    outcome: unchanged, schemaDigest, checkedAt, expiresAt }, 'test', 'mcp-another-server');
  expect(parseEventByType(check).success).toBe(true);
  function applyCheck() {
    return applyToolPolicy(reviewedPolicy(), check, 3);
  }
  expect(applyCheck).toThrow('MCP policy identity mismatch');
}
it('refuses a valid check from another server when applying this saved policy',
  refusesWrongSavedServer);

function changedCatalogue() {
  const changedDefinition = '{"description":"New behaviour","inputSchema":{"type":"object"},"name":"read"}';
  const changedRevision = sha256Hex(changedDefinition);
  const changedTool = { ...tool, revision: changedRevision, definition: changedDefinition };
  const addedDefinition = '{"inputSchema":{"type":"object"},"name":"write"}';
  const addedRevision = sha256Hex(addedDefinition);
  const addedTool = { ...tool, name: 'write', revision: addedRevision, definition: addedDefinition };
  const revisions = [{ name: 'read', revision: changedRevision },
    { name: 'write', revision: addedRevision }];
  const encoded = JSON.stringify(revisions);
  const digest = sha256Hex(encoded);
  return { ...catalogue, toolCount: 2, schemaDigest: digest, tools: [changedTool, addedTool] };
}

function blocksChangedAndAddedTools() {
  const nextCatalogue = changedCatalogue();
  const change = record('mcp.tools_changed', { serverId: 'fixture',
    previousSchemaDigest: schemaDigest, newSchemaDigest: nextCatalogue.schemaDigest,
    catalogue: nextCatalogue });
  const state = applyToolPolicy(reviewedPolicy(), change, 3);
  expect(state.tools).toMatchObject([
    { name: 'read', reviewed: false, mode: 'block' },
    { name: 'write', reviewed: false, mode: 'block' },
  ]);
  expect(state.policyRevision).toBe(3);
  expect(state.published).toBe(false);
}
it('clears the review and mode of changed and added definitions', blocksChangedAndAddedTools);

function refusesMismatchedChange(field: 'serverId' | 'previousSchemaDigest' | 'newSchemaDigest') {
  const nextCatalogue = changedCatalogue();
  const data = { serverId: 'fixture', previousSchemaDigest: schemaDigest,
    newSchemaDigest: nextCatalogue.schemaDigest, catalogue: nextCatalogue };
  if (field === 'serverId') data.catalogue = { ...nextCatalogue, serverId: 'another-server' };
  else data[field] = 'f'.repeat(64);
  const change = record('mcp.tools_changed', data);
  function applyChange() {
    return applyToolPolicy(reviewedPolicy(), change, 3);
  }
  expect(applyChange).toThrow();
}
it.each(['serverId', 'previousSchemaDigest', 'newSchemaDigest'] as const)(
  'refuses a changed snapshot with a mismatched %s', refusesMismatchedChange);

function refusesInvalidModeChoice(kind: 'connection' | 'revision' | 'review') {
  const reviewed = reviewedPolicy();
  const before = { ...reviewed,
    tools: [{ ...reviewed.tools[0]!, mode: 'block' as const }] };
  const mode = { serverId: 'fixture', connectionId: 'installed', toolName: 'read',
    toolRevision: revision, mode: 'allow', setBy: 'admin' };
  let saved = before;
  if (kind === 'connection') mode.connectionId = 'another-connection';
  else if (kind === 'revision') mode.toolRevision = 'f'.repeat(64);
  else saved = { ...before, tools: [{ ...before.tools[0]!, reviewed: false, mode: 'block' }] };
  const after = applyToolPolicy(saved, record('mcp.tool_mode_set', mode), 3);
  expect(after.tools).toEqual(saved.tools);
}
it.each(['connection', 'revision', 'review'] as const)(
  'does not apply a mode with mismatched %s evidence', refusesInvalidModeChoice);

function restrictionsSurviveReplay() {
  const reviewed = reviewedPolicy();
  const publication = record('mcp.server_published', { serverId: 'fixture', publishedBy: 'admin' });
  const published = applyToolPolicy(reviewed, publication, 3);
  const restriction = record('mcp.tool_mode_set', { serverId: 'fixture', connectionId: 'installed',
    toolName: 'read', toolRevision: revision, mode: 'block', setBy: 'admin' });
  const blocked = applyToolPolicy(published, restriction, 4);
  expect(blocked).toMatchObject({ published: true, policyRevision: 4,
    tools: [{ reviewed: true, mode: 'block' }] });
  const widening = record('mcp.tool_mode_set', { serverId: 'fixture', connectionId: 'installed',
    toolName: 'read', toolRevision: revision, mode: 'allow', setBy: 'admin' });
  expect(applyToolPolicy(blocked, widening, 5)).toMatchObject({ published: false });
}
it('applies Block immediately and keeps it on replay; widening withdraws publication',
  restrictionsSurviveReplay);

function clearsChangedCostReview() {
  const tools = [{ ...tool, costCents: undefined }];
  const snapshot = { ...catalogue, tools };
  const change = record('mcp.tools_changed', { serverId: 'fixture',
    previousSchemaDigest: schemaDigest, newSchemaDigest: schemaDigest, catalogue: snapshot });
  const state = applyToolPolicy(reviewedPolicy(), change, 3);
  expect(state.tools).toMatchObject([{ reviewed: false, mode: 'block' }]);
}
it('clears review when cost evidence changes even with the same definition', clearsChangedCostReview);

function clearsChangedReviewBinding(binding: 'connection' | 'account') {
  let snapshot: typeof catalogue;
  if (binding === 'connection') {
    snapshot = { ...catalogue, connectionId: 'another-connection' };
  } else {
    snapshot = { ...catalogue, accountMode: 'company' };
  }
  const change = record('mcp.tools_changed', { serverId: 'fixture',
    previousSchemaDigest: schemaDigest, newSchemaDigest: schemaDigest, catalogue: snapshot });
  const reviewed = reviewedPolicy();
  const state = applyToolPolicy(reviewed, change, 3);
  expect(state.connectionId).toBe(snapshot.connectionId);
  expect(state.accountMode).toBe(snapshot.accountMode);
  expect(state.tools).toMatchObject([{ name: 'read', reviewed: false, mode: 'block' }]);
  expect(state.published).toBe(false);
  const publication = record('mcp.server_published', { serverId: 'fixture', publishedBy: 'admin' });
  const published = applyToolPolicy(state, publication, 4);
  expect(published.tools).toMatchObject([{ reviewed: false, mode: 'block' }]);
}
it.each(['connection', 'account'] as const)(
  'clears the review when the %s binding changes with the same tool', clearsChangedReviewBinding);

function appliesValidModeChoice() {
  const reviewed = reviewedPolicy();
  const before = { ...reviewed,
    tools: [{ ...reviewed.tools[0]!, mode: 'block' as const }] };
  const mode = record('mcp.tool_mode_set', { serverId: 'fixture', connectionId: 'installed',
    toolName: 'read', toolRevision: revision, mode: 'allow', setBy: 'admin' });
  const after = applyToolPolicy(before, mode, 3);
  expect(after.tools).toMatchObject([{ reviewed: true, mode: 'allow' }]);
}
it('applies Allow when the connection, revision and review all match', appliesValidModeChoice);

function publishedIncompleteReview() {
  const incompleteTool = { ...tool, review: undefined };
  const incompleteCatalogue = { ...catalogue, tools: [incompleteTool] };
  const discovery = record('mcp.server_discovered', incompleteCatalogue);
  const discovered = applyToolPolicy(emptyToolPolicy(), discovery, 1);
  const choice = { name: 'read', revision,
    reviewDigest: toolReviewDigest(incompleteTool), mode: 'block' };
  const reviewData = { serverId: 'fixture', connectionId: 'installed', accountMode: 'none',
    catalogueDigest: schemaDigest, policyRevision: 1, reviewedBy: 'admin', tools: [choice] };
  const reviewed = applyToolPolicy(discovered, record('mcp.server_reviewed', reviewData), 2);
  const publication = record('mcp.server_published', { serverId: 'fixture', publishedBy: 'admin' });
  const published = applyToolPolicy(reviewed, publication, 3);
  expect(published).toMatchObject({ reviewRevision: 2, published: true,
    tools: [{ reviewed: true, mode: 'block' }] });
  const legacyData = { ...reviewData, policyRevision: 3,
    tools: [{ ...choice, mode: 'allow' }] };
  return { published, legacyReview: record('mcp.server_reviewed', legacyData) };
}

function refusesWrongLegacyReviewer(kind: 'non-human' | 'different-human') {
  const { published, legacyReview } = publishedIncompleteReview();
  const principal = kind === 'non-human'
    ? { kind: 'system' as const, id: 'admin' }
    : { kind: 'human' as const, id: 'another-admin' };
  const forged = { ...legacyReview, principal };
  function applyForgedReview() {
    return applyToolPolicy(published, forged, 4);
  }
  expect(applyForgedReview).toThrow('Tool review does not match the saved catalogue');
}
it.each(['non-human', 'different-human'] as const)(
  'refuses a legacy Allow review from a %s principal', refusesWrongLegacyReviewer);

function clearsExistingLegacyReviewAndPublication() {
  const { published, legacyReview } = publishedIncompleteReview();
  const blocked = applyToolPolicy(published, legacyReview, 4);
  expect(blocked.tools).toMatchObject([{ reviewed: false, mode: 'block' }]);
  expect(blocked.reviewRevision).toBeUndefined();
  expect(blocked.published).toBe(false);
}
it('clears an existing review revision and publication on an incomplete legacy Allow review',
  clearsExistingLegacyReviewAndPublication);
