/** @file Verify that a hosted tool catalogue belongs to the exact reviewed Pod and image. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { StoredEvent, AppendCommand } from '@opencrane/event-store/contract';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { natsFixture } from '@opencrane/event-store/testing';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import {
  applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable,
} from '@opencrane/projections/tool-policy';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import {
  captureHostedStart, type HostedCaptureTransport,
} from '@opencrane/tools-catalogue/hosted-capture';
import { discoverInventory } from '@opencrane/agents-catalogue/discover';

import { AccessRole, MessageField, WorkStatus } from '../../../conversations/examples.ts';
import { Discovery, ToolExample } from './examples.ts';

const privateCache = 'private';
const reviewCaption = 'Echo';
const installation = 'test';
const serverRegistered = 'mcp.server_registered';
const imageChecked = 'mcp.image_checked';
const hosted = 'hosted';
const startupCredential = 'startup_lasting';
const rawBearer = 'raw_bearer';
const registrationChange = 'registration';
const imageChange = 'image';
const platformChange = 'platform';
const verdictChange = 'verdict';
const arm64 = 'linux/arm64';
const x64 = 'linux/amd64';
const failedCheck = 'fail';
const passedCheck = 'pass';
const changedSource = 'source';
const changedPrincipal = 'principal';
const changedRun = 'run';
const startObserved = 'mcp.hosted_start_observed';

const serverId = 'hosted-fixture';
const imageDigest = 'a'.repeat(64);
const locator = `ghcr.io/example/fixture@sha256:${imageDigest}`;
type HostedRun = Awaited<ReturnType<HostedCaptureTransport['observe']>>;
const run: HostedRun = { imageDigest, platform: x64, podUid: 'pod-one',
  workloadSpecDigest: 'b'.repeat(64), runGeneration: 1 };
const discovery = { resultType: Discovery.Complete, ttlMs: 60_000, cacheScope: privateCache,
  supportedVersions: [Discovery.Version], capabilities: { tools: {} },
  _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Fixture', version: '1' } } };
const tool = { name: 'echo', description: 'Echo text', inputSchema: { type: ToolExample.Object },
  outputSchema: { type: ToolExample.Object },
  _meta: { 'io.opencrane/costCents': 0,
    'io.opencrane/review': { action: reviewCaption, consequence: 'Return the input.',
      targetArgument: 'value', fields: ['value'], stepUp: false } } };
let fixture: Awaited<ReturnType<typeof natsFixture>>;

type TestSchema = { type: string; properties?: Record<string, never> };
type EchoDefinition = typeof tool & {
  inputSchema: TestSchema;
  outputSchema: TestSchema;
};

/** Simulate one checked Pod with observations and discovery replies for the chosen tool. */
function transport(currentRun: HostedRun = run, definition: EchoDefinition = tool)
{
  const observe = vi.fn<HostedCaptureTransport['observe']>();
  observe.mockResolvedValue(currentRun);

  /** Answer discovery and tool listing from the same observed run. */
  function reply(method: Parameters<HostedCaptureTransport['request']>[0])
  {
    const result = method === Discovery.Discover ? discovery :
      { resultType: Discovery.Complete, ttlMs: 60_000, cacheScope: privateCache, tools: [definition] };
    return Promise.resolve(JSON.stringify(result));
  }
  const request = vi.fn(reply);
  return { observe, request };
}

/** Save a registration or an image check under the expected principal. */
async function save(type: string, data: EventPayload, sequence: number,
  targetServerId = serverId, silo: string = installation)
{
  const event = envelope(silo, `mcp-${targetServerId}`, type, data);
  if (type === serverRegistered)
    event.principal = { kind: MessageField.Human, id: AccessRole.Admin };
  if (type === imageChecked) {
    event.source = 'models';
    event.principal = { kind: MessageField.System, id: 'models' };
  }
  const result = await fixture.store.append({ event, expectedSequence: sequence });
  assert.equal(result.status, WorkStatus.Appended);
  if (result.status === WorkStatus.Appended) {
    return result.sequence;
  }
  throw new Error('Fixture event was not saved');
}

/** Register an image with matching checks for one silo and one server. */
async function admitted(expiryOffsetMs = 60_000, targetServerId = serverId,
  silo: string = installation, databaseAgeMs = 0)
{
  const registration = { serverId: targetServerId, kind: hosted, locator, registeredBy: AccessRole.Admin,
    installation: { attemptId: 1, platform: x64,
      upstream: { host: 'api.example.com', port: 443 } } };
  const registrationSequence = await save(serverRegistered, registration, 0,
    targetServerId, silo);
  const checkedAt = new Date(Date.now() - 1000).toISOString();
  const expiresAt = new Date(Date.now() + expiryOffsetMs).toISOString();
  const receipt = { verdict: passedCheck, checkedAt, expiresAt, engineVersion: 'fixture',
    reportDigest: 'c'.repeat(64) };
  const databaseUpdatedAt = new Date(Date.parse(checkedAt) - databaseAgeMs).toISOString();
  const database = { ...receipt, databaseDigest: 'd'.repeat(64), databaseUpdatedAt };
  const checked = { serverId: targetServerId, attemptId: 1, imageDigest, platform: x64,
    checks: { signature: receipt, licence: receipt, vulnerability: database, malware: database } };
  await save(imageChecked, checked, registrationSequence, targetServerId, silo);
  return Date.parse(databaseUpdatedAt);
}

/** Read the published catalogue and review from the saved history. */
async function policy()
{
  const rows = await history(fixture.store, `mcp-${serverId}`, installation);
  return toolPolicyFromRows(rows);
}

/** Find a specific receipt without relying on the order of unrelated events. */
function eventOfType(rows: StoredEvent[], type: string)
{

  /** Select only the requested event. */
  function matches(row: StoredEvent)
  {
    return row.event.type === type;
  }
  return rows.find(matches);
}

/** Create an empty event log for this hosted discovery. */
async function start()
{
  fixture = await natsFixture();
}
beforeEach(start);

/** Release the event log after the capture attempt. */
async function close()
{
  await fixture.close();
}
afterEach(close);

it('keeps a clean signed image closed until this run has captured its definitions',
  async function requiresCapture()
  {
    await admitted();
    assert.equal((await policy()).catalogue, null);
    const checked = transport();
    const result = await captureHostedStart(fixture.store, installation, serverId, run, checked);
    const saved = await policy();
    assert.equal(result.schemaDigest, saved.catalogue?.schemaDigest);
    const definitionCheck = expect(saved.catalogue?.tools?.[0]?.definition);
    definitionCheck.toContain('Echo text');
    assert.equal(saved.tools[0]?.mode, ToolExample.Block);
    assert.equal(saved.published, false);
    assert.equal(checked.request.mock.calls.length, 2);
    const admittedForUse = { ...saved, published: true, driftHeld: false };
    assert.ok(saved.admissionExpiresAt);
    const expiresAt = Date.parse(saved.admissionExpiresAt);
    assert.equal(isToolPolicyAvailable(admittedForUse, expiresAt), false);
  });

/** A fresh receipt cannot extend the lifetime of the data the scanner used. */
async function limitsCaptureToDatabaseAge()
{
  const dayMs = 86_400_000;
  const hourMs = 3_600_000;
  const updated = await admitted(2 * hourMs, serverId, installation, dayMs - hourMs);
  const checked = transport();
  await captureHostedStart(fixture.store, installation, serverId, run, checked);
  const saved = await policy();
  const expiry = new Date(updated + dayMs).toISOString();
  assert.equal(saved.admissionExpiresAt, expiry);
}

it('ends admission once the scanner database is a day old', limitsCaptureToDatabaseAge);

it('uses stable field ordering and changes the digest for edited declarations',
  async function detectsDefinitionChanges()
  {
    const base = transport();
    const reordered = transport(run, { inputSchema: { type: ToolExample.Object },
      _meta: tool._meta, outputSchema: { type: ToolExample.Object }, description: 'Echo text',
        name: 'echo' });
    const changedDescription = transport(run, { ...tool, description: 'Changed' });
    const changedInput = transport(run, { ...tool, inputSchema: { type: ToolExample.Object,
      properties: {} } });
    const changedOutput = transport(run, { ...tool, outputSchema: { type: ToolExample.Object,
      properties: {} } });

    /** Compare the saved declaration independently of the order of its fields. */
    async function digest(source: ReturnType<typeof transport>)
    {
      const inventory = await discoverInventory(source.request);
      return inventory.schemaDigest;
    }
    assert.equal(await digest(reordered), await digest(base));
    assert.notEqual(await digest(changedDescription), await digest(base));
    assert.notEqual(await digest(changedInput), await digest(base));
    assert.notEqual(await digest(changedOutput), await digest(base));
  });

it('refuses a foreign image or Pod before asking the fixture for tools',
  async function refusesOtherPod()
  {
    await admitted();
    const wrongImage = transport({ ...run, imageDigest: 'e'.repeat(64) });
    await assert.rejects(captureHostedStart(fixture.store, installation, serverId, run, wrongImage));
    assert.equal(wrongImage.request.mock.calls.length, 0);
    const wrongPlatform = transport({ ...run, platform: arm64 });
    await assert.rejects(captureHostedStart(fixture.store, installation, serverId,
      { ...run, platform: arm64 }, wrongPlatform));
    assert.equal(wrongPlatform.request.mock.calls.length, 0);
    const wrongPod = transport({ ...run, podUid: 'replacement' });
    await assert.rejects(captureHostedStart(fixture.store, installation, serverId, run, wrongPod));
    assert.equal(wrongPod.request.mock.calls.length, 0);
    assert.equal((await policy()).catalogue, null);
  });

it('refuses expired evidence and a foreign silo',
  async function refusesStaleEvidence()
  {
    await admitted(-100);
    const checked = transport();
    await assert.rejects(captureHostedStart(fixture.store, installation, serverId, run, checked));
    await assert.rejects(captureHostedStart(fixture.store, 'foreign', serverId, run, checked));
    assert.equal(checked.request.mock.calls.length, 0);
  });

it('refuses a hosted registration requiring startup credentials',
  async function refusesStartupCredential()
  {
    const registration = { serverId, kind: hosted, locator, registeredBy: AccessRole.Admin,
      credentialContract: { credentialMode: startupCredential, materialKind: rawBearer,
        delivery: 'environment' } };
    await save(serverRegistered, registration, 0);
    const checked = transport();
    await assert.rejects(captureHostedStart(fixture.store, installation, serverId, run, checked));
    assert.equal(checked.request.mock.calls.length, 0);
  });

async function refusesChangedAdmissionIdentity(kind: typeof registrationChange | typeof imageChange | typeof platformChange | typeof verdictChange)
{
  const registration = { serverId,
    kind: hosted, locator, registeredBy: AccessRole.Admin,
    installation: { attemptId: 1,
      platform: kind === registrationChange ? arm64 : x64,
      upstream: { host: 'api.example.com', port: 443 } } };
  const registrationSequence = await save(serverRegistered, registration, 0);
  const checkedAt = new Date(Date.now() - 1000).toISOString();
  const receipt = { verdict: kind === verdictChange ? failedCheck : passedCheck, checkedAt,
    expiresAt: new Date(Date.now() + 60_000).toISOString(), engineVersion: 'fixture',
    reportDigest: 'c'.repeat(64), ...(kind === verdictChange ? { reasonCodes: ['signature_invalid'] } : {}) };
  const database = { ...receipt, databaseDigest: 'd'.repeat(64), databaseUpdatedAt: checkedAt };
  const checked = { serverId, attemptId: 1,
    imageDigest: kind === imageChange ? 'e'.repeat(64) : imageDigest,
    platform: kind === platformChange ? arm64 : x64,
    checks: { signature: receipt, licence: receipt, vulnerability: database, malware: database } };
  await save(imageChecked, checked, registrationSequence);
  const checkedTransport = transport();
  await assert.rejects(captureHostedStart(fixture.store, installation, serverId, run, checkedTransport));
  assert.equal(checkedTransport.request.mock.calls.length, 0);
}

it.each([registrationChange, imageChange, platformChange, verdictChange] as const)(
  'refuses hosted admission with a changed %s', refusesChangedAdmissionIdentity);

it('requires a new capture after a changed generation and holds the old review',
  async function changesGeneration()
  {
    await admitted();
    await captureHostedStart(fixture.store, installation, serverId, run, transport());
    const first = await policy();
    const declaration = first.catalogue?.tools?.[0];
    assert.ok(first.catalogue);
    assert.ok(declaration);
    assert.ok(first.connectionId);
    const review = { serverId, catalogueDigest: first.catalogue.schemaDigest,
      connectionId: first.connectionId, accountMode: Discovery.NoAccount,
        policyRevision: first.policyRevision,
      reviewedBy: AccessRole.Admin, tools: [{ name: declaration.name, revision: declaration.revision,
        reviewDigest: toolReviewDigest(declaration), mode: ToolExample.Block }] };
    const reviewed = envelope(installation, `mcp-${serverId}`, 'mcp.server_reviewed', review);
    reviewed.principal = { kind: MessageField.Human, id: AccessRole.Admin };
    assert.equal((await fixture.store.append({ event: reviewed,
      expectedSequence: first.sequence })).status, WorkStatus.Appended);
    assert.notEqual((await policy()).reviewRevision, undefined);
    const next = { ...run, podUid: 'pod-two', runGeneration: 2 };
    const changed = transport(next, { ...tool, description: 'New meaning' });
    await captureHostedStart(fixture.store, installation, serverId, next, changed);
    const current = await policy();
    assert.equal(current.previousCatalogue?.schemaDigest, first.catalogue?.schemaDigest);
    assert.notEqual(current.catalogue?.schemaDigest, first.catalogue?.schemaDigest);
    assert.equal(current.reviewRevision, undefined);
    assert.equal(current.tools[0]?.mode, ToolExample.Block);
    assert.equal(current.published, false);
    const old = transport();
    await assert.rejects(captureHostedStart(fixture.store, installation, serverId, run, old));
    assert.equal(old.request.mock.calls.length, 0);
  });

it('recovers a lost start reply and a worker restart without reusing another run',
  async function recoversStart()
  {
    await admitted();
    const append = fixture.store.append.bind(fixture.store);
    const lost = vi.spyOn(fixture.store, 'append');

    /** Record the start before losing the response to the worker. */
    async function loseStartReply(command: AppendCommand): Promise<never>
    {
      await append(command);
      throw new Error('reply lost');
    }
    lost.mockImplementationOnce(loseStartReply);
    const first = transport();
    await captureHostedStart(fixture.store, installation, serverId, run, first);
    lost.mockRestore();
    const restarted = transport();
    await captureHostedStart(fixture.store, installation, serverId, run, restarted);
    assert.equal(restarted.request.mock.calls.length, 0);
    const responseCheck = expect((await policy()).hostedRun);
    responseCheck.toEqual(run);
  });

/** A lost reply cannot turn a start from a different writer into permission to contact a Pod. */
async function refusesUntrustedStart(guard: typeof changedSource | typeof changedPrincipal)
{
  await admitted();
  const append = fixture.store.append.bind(fixture.store);
  const lost = vi.spyOn(fixture.store, 'append');
  const checked = transport();
  let recorded = false;

  /** Keep the real command id and workload while substituting one part of the writer identity. */
  async function loseStartReply(command: AppendCommand): Promise<never>
  {
    if (!command.event || typeof command.event !== 'object')
      throw new Error('Expected a hosted start');
    if (guard === changedSource)
      Object.assign(command.event, { source: 'untrusted' });
    else
      Object.assign(command.event, { principal: { kind: MessageField.Human, id: AccessRole.Admin } });
    const result = await append(command);
    recorded = result.status === WorkStatus.Appended;
    throw new Error('reply lost');
  }

  lost.mockImplementationOnce(loseStartReply);
  try
  {
    const capture = captureHostedStart(fixture.store, installation, serverId, run, checked);
    await assert.rejects(capture, /Hosted catalogue capture unavailable/);
    assert.ok(recorded);
    assert.equal(checked.request.mock.calls.length, 0);
  }
  finally
  {
    lost.mockRestore();
  }
}
it.each([changedSource, changedPrincipal] as const)(
  'sends no discovery request after recovering a start from a changed %s', refusesUntrustedStart);

it('gives each hosted history read a ten-second deadline',
  async function boundsHistoryReads()
  {
    await admitted();
    const readStream = fixture.store.readStream.bind(fixture.store);
    const deadlines: number[] = [];
    const observed = vi.spyOn(fixture.store, 'readStream');

    /** Observe each history deadline while preserving the requested range. */
    function recordDeadline(subject: string, fromSequence?: number, deadline?: number)
    {
      if (deadline !== undefined)
        deadlines.push(deadline);
      return readStream(subject, fromSequence, deadline);
    }
    observed.mockImplementation(recordDeadline);
    await captureHostedStart(fixture.store, installation, serverId, run, transport());
    assert.ok(deadlines.length > 0);
    assert.equal(deadlines.every(Number.isFinite), true);

    /** Allow a millisecond for rounding when checking the ten-second read limit. */
    function withinDeadline(deadline: number)
    {
      const maximumReadMs = 10_000;
      return deadline < performance.now() + maximumReadMs + 1;
    }
    assert.equal(deadlines.every(withinDeadline), true);
  });

/** Identify only the event whose acknowledgement the test will interrupt. */
function isCatalogue(command: AppendCommand): command is AppendCommand & {
  event: { type: typeof Discovery.Discovered };
}
{
  return command.event !== null && typeof command.event === 'object' &&
    'type' in command.event && command.event.type === Discovery.Discovered;
}

it('recovers a lost catalogue reply by reading the original saved snapshot',
  async function recoversCatalogue()
  {
    await admitted();
    const append = fixture.store.append.bind(fixture.store);
    const lost = vi.spyOn(fixture.store, 'append');

    /** Lose the response after the server has saved the catalogue. */
    async function loseCatalogueReply(command: AppendCommand)
    {
      const result = await append(command);
      if (isCatalogue(command)) {
        throw new Error('reply lost');
      }
      return result;
    }
    lost.mockImplementation(loseCatalogueReply);
    const checked = transport();
    const result = await captureHostedStart(fixture.store, installation, serverId, run, checked);
    lost.mockRestore();
    assert.equal(result.schemaDigest, (await policy()).catalogue?.schemaDigest);
    const restarted = transport();
    await captureHostedStart(fixture.store, installation, serverId, run, restarted);
    assert.equal(restarted.request.mock.calls.length, 0);
  });

async function refusesRecoveredCatalogueGuard(guard: typeof changedSource | typeof changedPrincipal | typeof changedRun)
{
  await admitted();
  const append = fixture.store.append.bind(fixture.store);
  const lost = vi.spyOn(fixture.store, 'append');

  /** Save an inconsistent source, principal or run before losing the append reply. */
  async function changeSavedCatalogue(command: AppendCommand)
  {
    if (isCatalogue(command)) {
      const attempted = command.event;
      if (guard === changedSource)
        Object.assign(attempted, { source: 'untrusted' });
      if (guard === changedPrincipal) {
        Object.assign(attempted, { principal: { kind: MessageField.Human, id: AccessRole.Admin } });
      }
      if (guard === changedRun && 'data' in attempted && attempted.data &&
          typeof attempted.data === 'object' && 'hostedRun' in attempted.data) {
        Object.assign(attempted.data, { hostedRun: {
          ...run, runGeneration: run.runGeneration + 1,
        } });
      }
      await append(command);
      throw new Error('reply lost');
    }
    return append(command);
  }
  lost.mockImplementation(changeSavedCatalogue);
  await assert.rejects(captureHostedStart(fixture.store, installation, serverId, run, transport()),
    /Hosted catalogue capture unavailable/);
  lost.mockRestore();
}

it.each([changedSource, changedPrincipal, changedRun] as const)(
  'refuses a recovered catalogue with a changed %s', refusesRecoveredCatalogueGuard);

it('keeps concurrent generation-one captures separate across servers and retries',
  async function separatesConcurrentCaptures()
  {
    const otherServerId = 'other-hosted-fixture';
    const otherRun = run;
    await admitted();
    await admitted(60_000, otherServerId);

    const firstTransport = transport();
    const secondTransport = transport(otherRun);
    const firstCapture = captureHostedStart(fixture.store, installation, serverId, run, firstTransport);
    const secondCapture = captureHostedStart(fixture.store, installation, otherServerId,
      otherRun, secondTransport);
    const results = await Promise.all([firstCapture, secondCapture]);
    assert.notEqual(results[0]?.schemaDigest, undefined);
    assert.notEqual(results[1]?.schemaDigest, undefined);

    const firstRows = await history(fixture.store, `mcp-${serverId}`, installation);
    const secondRows = await history(fixture.store, `mcp-${otherServerId}`, installation);
    const firstStart = eventOfType(firstRows, startObserved);
    const secondStart = eventOfType(secondRows, startObserved);
    const firstCatalogue = eventOfType(firstRows, Discovery.Discovered);
    const secondCatalogue = eventOfType(secondRows, Discovery.Discovered);
    assert.notEqual(firstStart?.event.id, undefined);
    assert.notEqual(secondStart?.event.id, firstStart?.event.id);
    assert.notEqual(firstCatalogue?.event.id, undefined);
    assert.notEqual(secondCatalogue?.event.id, firstCatalogue?.event.id);

    const firstRetry = transport();
    const secondRetry = transport(otherRun);
    const firstRetryCapture = captureHostedStart(fixture.store, installation, serverId, run, firstRetry);
    const secondRetryCapture = captureHostedStart(fixture.store, installation, otherServerId,
      otherRun, secondRetry);
    const retryResults = await Promise.all([firstRetryCapture, secondRetryCapture]);
    const retryResultsCheck = expect(retryResults);
    retryResultsCheck.toEqual(results);
    assert.equal(firstRetry.request.mock.calls.length, 0);
    assert.equal(secondRetry.request.mock.calls.length, 0);
  });

it('gives a later generation on the same Pod a different start id',
  async function separatesGenerations()
  {
    await admitted();
    await captureHostedStart(fixture.store, installation, serverId, run, transport());
    const next = { ...run, runGeneration: 2 };
    await captureHostedStart(fixture.store, installation, serverId, next, transport(next));
    const rows = await history(fixture.store, `mcp-${serverId}`, installation);

    /** Find the observation that identifies the hosted run. */
    function isStart(row: StoredEvent)
    {
      return row.event.type === startObserved;
    }
    const starts = rows.filter(isStart);
    assert.equal(starts.length, 2);
    assert.notEqual(starts[1]?.event.id, starts[0]?.event.id);
  });

it('gives a replacement Pod in the same generation a different start id',
  async function separatesReplacement()
  {
    await admitted();
    await captureHostedStart(fixture.store, installation, serverId, run, transport());
    const replacement = { ...run, podUid: 'pod-two' };
    const firstRows = await history(fixture.store, `mcp-${serverId}`, installation);
    const firstStart = eventOfType(firstRows, startObserved);
    const firstFixture = fixture;
    const secondFixture = await natsFixture();
    fixture = secondFixture;
    let replacementStart: StoredEvent | undefined;
    try {
      await admitted();
      await captureHostedStart(fixture.store, installation, serverId, replacement,
        transport(replacement));
      const replacementRows = await history(fixture.store, `mcp-${serverId}`, installation);
      replacementStart = eventOfType(replacementRows, startObserved);
    } finally {
      await secondFixture.close();
      fixture = firstFixture;
    }
    assert.notEqual(firstStart?.event.id, undefined);
    assert.notEqual(replacementStart?.event.id, firstStart?.event.id);
  });

it('gives the same hosted run in another silo a different start id',
  async function separatesInstallations()
  {
    await admitted();
    await captureHostedStart(fixture.store, installation, serverId, run, transport());
    const firstRows = await history(fixture.store, `mcp-${serverId}`, installation);
    const firstStart = eventOfType(firstRows, startObserved);
    const firstFixture = fixture;
    const secondFixture = await natsFixture();
    fixture = secondFixture;
    let secondStart: StoredEvent | undefined;
    try {
      await admitted(60_000, serverId, 'other-silo');
      await captureHostedStart(fixture.store, 'other-silo', serverId, run, transport());
      const secondRows = await history(fixture.store, `mcp-${serverId}`, 'other-silo');
      secondStart = eventOfType(secondRows, startObserved);
    } finally {
      await secondFixture.close();
      fixture = firstFixture;
    }
    assert.notEqual(firstStart?.event.id, undefined);
    assert.notEqual(secondStart?.event.id, firstStart?.event.id);
  });

it('ends the review after a new Pod even when its definitions are unchanged',
  async function holdsReview()
  {
    await admitted();
    await captureHostedStart(fixture.store, installation, serverId, run, transport());
    const first = await policy();
    const next = { ...run, podUid: 'pod-two', runGeneration: 2 };
    await captureHostedStart(fixture.store, installation, serverId, next, transport(next));
    const current = await policy();
    assert.equal(current.catalogue?.schemaDigest, first.catalogue?.schemaDigest);
    assert.ok(current.policyRevision > first.policyRevision);
    assert.equal(current.reviewRevision, undefined);
    assert.equal(current.published, false);
  });

it('closes a captured run when a new image check is requested',
  async function waitsForImageCheck()
  {
    await admitted();
    await captureHostedStart(fixture.store, installation, serverId, run, transport());
    const current = await policy();
    const request = { serverId, attemptId: 2, imageDigest, platform: run.platform,
      registrationRevision: 1, expectedSequence: current.sequence };
    const event = envelope(installation, `mcp-${serverId}`, 'mcp.image_check_requested', request);
    const closed = applyToolPolicy(current, event, current.sequence + 1);
    assert.equal(closed.admissionExpiresAt, undefined);
    assert.equal(closed.reviewRevision, undefined);
    assert.equal(isToolPolicyAvailable({ ...closed, published: true, driftHeld: false }), false);
  });

it('keeps the new run closed when the Pod changes during discovery',
  async function holdsChangedPod()
  {
    await admitted();
    const checked = transport();
    checked.observe.mockResolvedValueOnce(run);
    checked.observe.mockResolvedValueOnce({ ...run, podUid: 'replacement' });
    await assert.rejects(captureHostedStart(fixture.store, installation, serverId, run, checked),
      /Hosted catalogue capture unavailable/);
    const current = await policy();
    const hostedRunCheck = expect(current.hostedRun);
    hostedRunCheck.toEqual(run);
    assert.equal(current.catalogue, null);
    assert.equal(current.published, false);
  });

it('refuses a catalogue claiming a run that has not been saved; replay starts nothing',
  async function refusesUnsignedHistory()
  {
    await admitted();
    const source = transport();
    const inventory = await discoverInventory(source.request);
    const forged = envelope(installation, `mcp-${serverId}`, Discovery.Discovered,
      { serverId, ...inventory, hostedRun: run,
        connectionId: `installed-${serverId}`, accountMode: Discovery.NoAccount });
    const rows = await history(fixture.store, `mcp-${serverId}`, installation);
    let state = emptyToolPolicy();
    for (const row of rows)
      state = applyToolPolicy(state, row.event, row.sequence);

    /** Try applying a catalogue without the matching trusted start. */
    function applyForged()
    {
      return applyToolPolicy(state, forged, state.sequence + 1);
    }
    assert.throws(applyForged);
    const forgedStart = envelope(installation, `mcp-${serverId}`, startObserved,
      { serverId, ...run, admissionExpiresAt: new Date(Date.now() + 60_000).toISOString() });
    forgedStart.source = 'untrusted';
    forgedStart.principal = { kind: MessageField.Human, id: 'attacker' };

    /** Try applying a start that lacks the expected principal. */
    function applyForgedStart()
    {
      return applyToolPolicy(state, forgedStart, state.sequence + 1);
    }
    assert.throws(applyForgedStart);
    const checked = transport();
    const replayed = await policy();
    assert.equal(replayed.catalogue, null);
    assert.equal(checked.observe.mock.calls.length, 0);
    assert.equal(checked.request.mock.calls.length, 0);
  });
