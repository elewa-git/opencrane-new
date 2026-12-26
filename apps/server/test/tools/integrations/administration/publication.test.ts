/** @file Check that only the reviewed catalogue can be published or restored. */

import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';

import type { AppendCommand } from '@opencrane/event-store/contract';
import {
  prepareGatewayConfiguration, gatewayConfigurationCurrent,
} from '@opencrane/models/gateway-generation';
import { publicationEntry } from '@opencrane/tools-review/publication';
import { envelope } from '@opencrane/event-store/model-event';
import { losslessJson } from '@opencrane/events-json';
import { history } from '@opencrane/event-store/event-history';
import { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';
import {
  mcpPublicationIntentDataSchema,
} from '@opencrane/events-tools-catalogue/publication';
import { isToolPolicyAvailable } from '@opencrane/projections/tool-policy';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

import { buildServer } from '../../../../src/server.ts';
import {
  AccessRole, AssistantKind, WorkStatus, MessageField, HttpMethod,
} from '../../../conversations/examples.ts';
import { IntegrationExample } from '../support/examples.ts';
import { AdministrationExample } from '../../../support/tools/administration/examples.ts';
import {
  config, dbs, nats, feed, catalogue, app, runner, authorisation, headers,
  useIntegrationServices, fixture, append, member,
} from '../../../support/tools/administration/installation.ts';
import { exactReviewCommand } from '../../../support/tools/administration/catalogue.ts';

useIntegrationServices();

/** Review the current catalogue and prepare a publication against that revision. */
async function publicationRequest()
{
  const review = await exactReviewCommand();
  const request = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/review',
    headers: { ...headers(AdministrationExample.AdminSubject), origin: new URL(config.redirectUri).origin },
    payload: review };
  assert.equal((await app.inject(request)).statusCode, 200);
  const rows = await history(nats.store, 'mcp-odoo', AdministrationExample.Silo);
  const reviewRevision = rows.at(-1)!.sequence;
  return { ...request, url: '/api/org/integrations/odoo/publication',
    payload: { commandId: 'publish-odoo', expectedSequence: reviewRevision, reviewRevision } };
}

/** Use global event positions even when another member joins between commands. */
async function publishesAcrossUnrelatedEvents()
{
  const payload = await exactReviewCommand();
  await member('review-neighbour', AccessRole.Member);
  const reviewRequest = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/review',
    headers: { ...headers(AdministrationExample.AdminSubject),
      origin: new URL(config.redirectUri).origin }, payload };
  const review = await app.inject(reviewRequest);
  assert.equal(review.statusCode, 200, review.body);
  const reviewReceipt = appendReceiptSchema.parse(review.json());
  assert.equal(reviewReceipt.status, WorkStatus.Appended);
  assert.ok(reviewReceipt.sequence > payload.expectedSequence + 1);
  await runner.run(mcpCatalogue);
  const reviewed = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  assert.equal(reviewed.sequence, reviewReceipt.sequence);
  assert.equal(reviewed.reviewRevision, reviewReceipt.sequence);

  await member('publication-neighbour', AccessRole.Member);
  const publicationRequest = { ...reviewRequest, url: '/api/org/integrations/odoo/publication',
    payload: { commandId: 'publish-after-neighbours', expectedSequence: reviewed.sequence,
      reviewRevision: reviewReceipt.sequence } };
  const publication = await app.inject(publicationRequest);
  assert.equal(publication.statusCode, 200, publication.body);
  const publicationReceipt = appendReceiptSchema.parse(publication.json());
  assert.equal(publicationReceipt.status, WorkStatus.Appended);
  assert.ok(publicationReceipt.sequence > reviewReceipt.sequence + 1);
  await runner.run(mcpCatalogue);
  const saved = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  assert.equal(saved.sequence, publicationReceipt.sequence);
  const publicationCheck = expect(saved.publication);
  publicationCheck.toMatchObject(publicationRequest.payload);
}
it('returns global review and publication positions across unrelated events',
  publishesAcrossUnrelatedEvents);

/** Prepare the chosen command against the latest review before changing the policy. */
async function pendingRequest(stage: string)
{
  if (stage !== AdministrationExample.Review)
    return publicationRequest();
  const payload = await exactReviewCommand();
  const origin = new URL(config.redirectUri).origin;
  const session = headers(AdministrationExample.AdminSubject);
  const url = '/api/org/integrations/odoo/review';
  return { method: HttpMethod.Write, url, headers: { ...session, origin }, payload };
}

/** Reject a publication request for an older policy revision. */
async function refusesConcurrentPolicyChange(stage: string)
{
  const request = await pendingRequest(stage);
  const change = fixture(IntegrationExample.Unpublished, 'mcp-odoo', { serverId: 'odoo' });
  await nats.seed([change]);
  const before = await nats.store.head();
  const response = await app.inject(request);
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(await nats.store.head(), before);
}
it.each([AdministrationExample.Review, 'publication'])('refuses a concurrent policy change before %s',
  refusesConcurrentPolicyChange);

/** Distinguish a request to publish from a grant or a change at the Gateway. */
async function savesPublicationIntent()
{
  const request = await publicationRequest();
  const before = await nats.store.head();
  const first = await app.inject(request);
  assert.equal(first.statusCode, 200, first.body);
  const responseCheck = expect((await app.inject(request)).body);
  responseCheck.toEqual(first.body);
  assert.equal(await nats.store.head(), before + 1);
  const rows = await history(nats.store, 'mcp-odoo', AdministrationExample.Silo);
  const atCheck = expect(rows.at(-1)?.event);
  atCheck.toMatchObject({ type: IntegrationExample.Published,
    data: { ...request.payload, serverId: 'odoo', publishedBy: 'amina' } });
  const intent = mcpPublicationIntentDataSchema.parse(rows.at(-1)!.event.data);
  assert.match(intent.fragmentDigest, /^[a-f0-9]{64}$/u);
  await runner.run(mcpCatalogue);
  const saved = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  assert.equal(saved.published, false);
  assert.equal(saved.policyRevision, before + 1);
  assert.equal(saved.reviewRevision, request.payload.reviewRevision);
  const entry = publicationEntry(saved);
  assert.equal(intent.fragmentDigest, losslessJson(JSON.stringify(entry)).digest);
  await runner.rebuild(mcpCatalogue);
  const toolsCheck = expect(await catalogue.tools(AdministrationExample.Silo, 'odoo'));
  toolsCheck.toEqual(saved);
  assert.equal(await nats.store.head(), before + 1);
  const payload = { ...request.payload, reviewRevision: 1 };
  assert.equal((await app.inject({ ...request, payload })).statusCode, 409);
  await nats.seed([fixture(IntegrationExample.Unpublished, 'mcp-odoo', { serverId: 'odoo' })]);
  assert.equal((await app.inject(request)).body, first.body);
}
it('publication saves one intent without grants, approvals or replay preparation', savesPublicationIntent);

/** Check each reason the Server must reject a publication independently. */
async function refusesPublication(kind: string)
{
  const request = await publicationRequest();
  let expected = 409;
  if (kind === AccessRole.Member) {
    request.headers = { ...request.headers, ...headers('oidc-bob') };
    expected = 403;
  } else if (kind === AdministrationExample.Origin) {
    request.headers.origin = 'https://foreign.test';
    expected = 403;
  } else if (kind === AdministrationExample.Position) {
    request.payload.expectedSequence = 0;
  } else if (kind === AdministrationExample.Review) {
    const rows = await history(nats.store, 'mcp-odoo', AdministrationExample.Silo);
    const previous = mcpServerReviewedDataSchema.parse(rows.at(-1)!.event.data);
    const data = { ...previous, policyRevision: request.payload.reviewRevision };
    const saved = envelope(AdministrationExample.Silo, 'mcp-odoo',
      AdministrationExample.ReviewedServer, data);
    const event = { ...saved, principal: { kind: MessageField.Human, id: 'amina' } };
    await nats.seed([event]);
    request.payload.expectedSequence = await nats.store.head('mcp-odoo');
  } else if (kind === AdministrationExample.Secret) {
    Object.assign(request.payload, { token: 'publication-secret-canary' });
    expected = 400;
  } else {
    const reasons: Record<string, string> = { rejected: AdministrationExample.UnsafeAddress,
      startup: 'startup_contract_unverified' };
    const reason = reasons[kind];
    const type = reason ? AdministrationExample.RejectedServer : AdministrationExample.CheckedCatalogue;
    const data = reason ? { reason } : { outcome: WorkStatus.Failed, reason: IntegrationExample.Unavailable,
      checkedAt: new Date().toISOString() };
    const event = envelope(AdministrationExample.Silo, 'mcp-odoo', type, { serverId: 'odoo', ...data });
    await nats.seed([event]);
    request.payload.expectedSequence = await nats.store.head('mcp-odoo');
  }
  const before = await nats.store.head();
  const response = await app.inject(request);
  assert.equal(response.statusCode, expected, response.body);
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain('publication-secret-canary');
  assert.equal(await nats.store.head(), before);
}
it.each([AccessRole.Member, AdministrationExample.Origin, AdministrationExample.Position,
  AdministrationExample.Review, AdministrationExample.Secret, AdministrationExample.Rejected,
  AdministrationExample.Startup, WorkStatus.Failed])(
  'publication refuses %s independently', refusesPublication);

/** Keep a rejection effective until a later discovery succeeds. */
async function rejectionSurvivesReview()
{
  const review = await exactReviewCommand();
  const snapshot = (await catalogue.tools(AdministrationExample.Silo, 'odoo')).catalogue!;
  const rejection = envelope(AdministrationExample.Silo, 'mcp-odoo', AdministrationExample.RejectedServer,
    { serverId: 'odoo', reason: AdministrationExample.UnsafeAddress });
  await nats.seed([rejection]);
  const rejectedPosition = await nats.store.head('mcp-odoo');
  const request = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/review',
    headers: { ...headers(AdministrationExample.AdminSubject), origin: new URL(config.redirectUri).origin },
    payload: { ...review, expectedSequence: rejectedPosition, policyRevision: rejectedPosition } };
  assert.equal((await app.inject(request)).statusCode, 200);
  await runner.run(mcpCatalogue);
  const reviewed = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  const entry = expect.soft(publicationEntry(reviewed));
  entry.toBeNull();
  const publication = { ...request, url: '/api/org/integrations/odoo/publication',
    payload: { commandId: 'publish-rejected', expectedSequence: reviewed.sequence,
      reviewRevision: reviewed.reviewRevision! } };
  const before = await nats.store.head();
  const refused = await app.inject(publication);
  const reply = expect.soft(refused.statusCode);
  reply.toBe(409);
  const unchanged = expect.soft(await nats.store.head());
  unchanged.toBe(before);
  const unavailable = expect(prepareGatewayConfiguration(nats.store, AdministrationExample.Silo,
    'odoo', 'publish-rejected'));
  await unavailable.rejects.toThrow('Publication is unavailable');
  const historyCheck = expect(await history(nats.store, 'gateway-config-test', AdministrationExample.Silo));
  historyCheck.toEqual([]);

  const rediscovery = envelope(AdministrationExample.Silo, 'mcp-odoo',
    AdministrationExample.Discovered, snapshot);
  await nats.seed([rediscovery]);
  const discoveredPosition = await nats.store.head('mcp-odoo');
  const newReview = { ...request, payload: { ...review, commandId: 'review-rediscovered',
    expectedSequence: discoveredPosition, policyRevision: discoveredPosition } };
  assert.equal((await app.inject(newReview)).statusCode, 200);
  const newReviewPosition = await nats.store.head('mcp-odoo');
  const newPublication = { ...publication, payload: { commandId: 'publish-rediscovered',
    expectedSequence: newReviewPosition, reviewRevision: newReviewPosition } };
  assert.equal((await app.inject(newPublication)).statusCode, 200);
  const prepared = await prepareGatewayConfiguration(nats.store, AdministrationExample.Silo, 'odoo',
    'publish-rediscovered');
  assert.equal(prepared.generation, 1);
  assert.equal(prepared.members.length, 1);
  assert.equal(prepared.members[0]?.entry.reviewRevision, newReviewPosition);
}
it('publication keeps rejection through review until successful rediscovery', rejectionSurvivesReview);

/** Prepare competing Gateway configurations and check their saved order. */
async function preparesSerialGenerations()
{
  const first = await publicationRequest();
  assert.equal((await app.inject(first)).statusCode, 200);
  const state = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  await nats.seed([fixture(AdministrationExample.Discovered, 'mcp-second',
    { ...state.catalogue, serverId: 'second' })]);
  const position = await nats.store.head('mcp-second');
  const originalRows = await history(nats.store, 'mcp-odoo', AdministrationExample.Silo);
  const original = mcpServerReviewedDataSchema.parse(originalRows.at(-2)!.event.data);
  const { serverId: _server, reviewedBy: _reviewer, ...choices } = original;
  const review = { ...choices, commandId: 'review-second',
    expectedSequence: position, policyRevision: position };
  const secondReview = { ...first, url: '/api/org/integrations/second/review', payload: review };
  assert.equal((await app.inject(secondReview)).statusCode, 200);
  const secondPosition = await nats.store.head('mcp-second');
  const second = { ...first, url: '/api/org/integrations/second/publication',
    payload: { commandId: 'publish-second', expectedSequence: secondPosition,
      reviewRevision: secondPosition } };
  assert.equal((await app.inject(second)).statusCode, 200);
  const reads = vi.spyOn(nats.store, 'readStream');
  const appendEvent = nats.store.append.bind(nats.store);
  let arrived = 0;
  let release = function releaseWaiting()
  {};

  /** Hold both writers until they have read the same configuration. */
  function waitForBoth(resolve: () => void)
  {
    release = resolve;
  }
  const bothStarted = new Promise<void>(waitForBoth);

  /** Release the competing writes at the same point in the event stream. */
  async function compete(command: AppendCommand)
  {
    if (command.expectedSequence === 0) {
      arrived++;
      if (arrived === 2)
        release();
      await bothStarted;
    }
    return appendEvent(command);
  }
  const appends = vi.spyOn(nats.store, 'append');
  appends.mockImplementation(compete);
  const records = await Promise.all([
    prepareGatewayConfiguration(nats.store, AdministrationExample.Silo, 'odoo', 'publish-odoo'),
    prepareGatewayConfiguration(nats.store, AdministrationExample.Silo, 'second', 'publish-second'),
  ]);

  /** Compare the revisions in the order the Gateway will see them. */
  function byGeneration(left: typeof records[number], right: typeof records[number])
  {
    return left.generation - right.generation;
  }
  records.sort(byGeneration);
  const attempts = expect(appends);
  attempts.toHaveBeenCalledTimes(3);
  assert.equal(records[0].generation, 1);
  assert.equal(records[1].generation, 2);
  assert.equal(records[1].members.length, 2);
  const stringifyCheck = expect(JSON.stringify(records));
  stringifyCheck.not.toContain('canary');
  const { recordDigest, ...saved } = records[1];
  assert.equal(recordDigest, losslessJson(JSON.stringify(saved)).digest);
  assert.equal(await gatewayConfigurationCurrent(nats.store, AdministrationExample.Silo, records[0]), false);
  for (const [subject] of reads.mock.calls) {
    assert.doesNotMatch(subject, /[* >]/u);
  }
  const repeated = await prepareGatewayConfiguration(nats.store, AdministrationExample.Silo, 'odoo',
    'publish-odoo');
  const published = expect(records);
  published.toContainEqual(repeated);
  assert.equal(await gatewayConfigurationCurrent(nats.store, AdministrationExample.Silo, records[1]), true);
  await nats.seed([fixture(IntegrationExample.Unpublished, 'mcp-odoo', { serverId: 'odoo' })]);
  assert.equal(await gatewayConfigurationCurrent(nats.store, AdministrationExample.Silo, records[1]), false);
  assert.equal((await history(nats.store, 'gateway-config-test', AdministrationExample.Silo)).length, 2);
}
it('publication preparation serialises concurrent changes and records exact sources',
  preparesSerialGenerations);

/** Exclude a server with incomplete or unsafe access settings. */
async function refusesUnsafeEntry(field: string)
{
  await publicationRequest();
  await runner.run(mcpCatalogue);
  const state = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  assert.notEqual(publicationEntry(state), null);
  if (field === AdministrationExample.Reviewed)
    state.tools[0]!.reviewed = false;
  if (field === AdministrationExample.Cost)
    delete state.tools[0]!.costCents;
  if (field === AdministrationExample.Startup)
    state.startupReviewRequired = true;
  if (field === AdministrationExample.Expiry)
    state.expiresAt = '2020-01-01T00:00:00Z';
  if (field === IntegrationExample.Company)
    state.accountMode = IntegrationExample.Company;
  assert.equal(publicationEntry(state), null);
}
it.each([AdministrationExample.Reviewed, AdministrationExample.Cost, AdministrationExample.Startup,
  AdministrationExample.Expiry, IntegrationExample.Company])(
  'publication entry refuses %s as its sole invalid field', refusesUnsafeEntry);

/** Include a reviewed server that uses personal credentials. */
async function allowsReviewedPersonalEntry()
{
  await publicationRequest();
  await runner.run(mcpCatalogue);
  const state = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  state.accountMode = AssistantKind.Personal;
  const publicationEntryCheck = expect(publicationEntry(state));
  publicationEntryCheck.toMatchObject({ accountMode: AssistantKind.Personal });
}
it('publication entry includes a reviewed personal server', allowsReviewedPersonalEntry);

/** Prepare a replacement while keeping an existing drift hold in force. */
async function preparesHeldEntry()
{
  await publicationRequest();
  await runner.run(mcpCatalogue);
  const state = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  const reviewed = publicationEntry(state);
  assert.notEqual(reviewed, null);
  state.driftHeld = true;
  const publicationEntryCheck = expect(publicationEntry(state));
  publicationEntryCheck.toEqual(reviewed);
  assert.equal(state.driftHeld, true);
  const published = { ...state, published: true };
  assert.equal(isToolPolicyAvailable(published), false);
  state.policyRevision += 1;
  assert.equal(publicationEntry(state), null);
}
it('prepares a reviewed replacement without releasing its drift hold', preparesHeldEntry);

/** Keep records without a current review out of the Gateway configuration. */
async function refusesLegacyGeneration()
{
  await publicationRequest();
  await nats.seed([fixture(IntegrationExample.Published, 'mcp-odoo',
    { serverId: 'odoo', publishedBy: 'amina' })]);
  const rows = await history(nats.store, 'mcp-odoo', AdministrationExample.Silo);

  /** Identify the publication created before the current review rules. */
  function isLegacy(row: typeof rows[number])
  {
    return row.event.type === IntegrationExample.Published;
  }
  const legacy = rows.findLast(isLegacy)!;
  const unavailable = expect(prepareGatewayConfiguration(nats.store, AdministrationExample.Silo,
    'odoo', legacy.event.commandId!));
  await unavailable.rejects.toThrow();
  const historyCheck = expect(await history(nats.store, 'gateway-config-test', AdministrationExample.Silo));
  historyCheck.toEqual([]);
  const reads = vi.spyOn(nats.store, 'readStream');
  const invalid = expect(prepareGatewayConfiguration(nats.store, AdministrationExample.Silo, '*',
    'invalid'));
  await invalid.rejects.toThrow('Invalid entity subject');
  const readsCheck = expect(reads);
  readsCheck.not.toHaveBeenCalled();
}
it('publication preparation excludes legacy publication', refusesLegacyGeneration);

/** Check the response, log and stream for untrusted private input. */
async function hidesPublicationSecrets()
{
  const request = await publicationRequest();
  let logs = AdministrationExample.Empty;
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback)
    {
      logs += chunk.toString(); callback();
    },
  });
  vi.stubEnv('LOG_LEVEL', 'info');
  const integrations = { silo: AdministrationExample.Silo, store: nats.store, feed, catalogue,
    binding: authorisation.binding };
  const logged = buildServer(config, { logDestination: sink, integrations });
  const payload = { ...request.payload, token: 'publication-secret-canary' };
  try {
    const refused = await logged.inject({ ...request, payload });
    assert.equal(refused.statusCode, 400);
    const bodyCheck = expect(refused.body);
    bodyCheck.not.toContain('canary');
    const accepted = await logged.inject(request);
    assert.equal(accepted.statusCode, 200);
    const publicationReply = expect(accepted.body);
    publicationReply.not.toContain('canary');
    const rows = await history(nats.store, 'mcp-odoo', AdministrationExample.Silo);
    const stringifyCheck = expect(JSON.stringify(rows.at(-1)));
    stringifyCheck.not.toContain('canary');
    const logsCheck = expect(logs);
    logsCheck.not.toContain('canary');
  } finally {
    await logged.close();
    vi.unstubAllEnvs();
  }
}
it('publication keeps secret input out of replies, logs and new events', hidesPublicationSecrets);

/** Read a command result after a slow access check without starting new work. */
async function readsPublicationStatus()
{
  const request = await publicationRequest();
  assert.equal((await app.inject(request)).statusCode, 200);
  await runner.run(mcpCatalogue);
  const position = await nats.store.head();
  const read = nats.store.readStream.bind(nats.store);
  const realNow = performance.now.bind(performance);
  let elapsed = 0;

  /** Control elapsed time without sleeping while the history is read. */
  function now()
  {
    return realNow() + elapsed;
  }

  /** Delay only the permission stream used by the current request. */
  async function* slowMember(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] === AdministrationExample.AdminStream)
      elapsed += 2500;
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(now);
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(slowMember);
  const paths = ['/api/org/integrations/odoo/publication',
    '/api/org/integrations/changes/publish-odoo'];
  const append = vi.spyOn(nats.store, 'append');
  const probe = vi.spyOn(globalThis, 'fetch');
  const heads = vi.spyOn(nats.store, 'head');
  try {
    for (const url of paths) {
      const response = await app.inject({ url, headers: headers(AdministrationExample.AdminSubject) });
      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['cache-control'], 'no-store');
      const jsonCheck = expect(messageObjectSchema.parse(response.json()));
      jsonCheck.toMatchObject({ status: IntegrationExample.Applying, stage: 'preparation',
        changeRef: 'publish-odoo' });
      for (const sub of ['oidc-bob', 'outsider']) {
        const refused = await app.inject({ url, headers: headers(sub) });
        assert.equal(refused.statusCode, 403);
        const bodyCheck = expect(refused.body);
        bodyCheck.not.toContain('publish-odoo');
      }
    }
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    const probeCheck = expect(probe);
    probeCheck.not.toHaveBeenCalled();
    const headsCheck = expect(heads);
    headsCheck.not.toHaveBeenCalled();
    assert.equal(await nats.store.head(), position);
  } finally {
    vi.restoreAllMocks();
  }
}
it('reads publication by server and original command without starting work', readsPublicationStatus);

/** Route a hosted installation command to its original registration. */
async function keepsHostedChangeSeparate()
{
  const request = await publicationRequest();
  assert.equal((await app.inject(request)).statusCode, 200);
  const commandId = 'hosted-original';
  const hash = createHash('sha256');
  hash.update(JSON.stringify([AdministrationExample.Silo, commandId]));
  const serverId = hash.digest('hex');
  const saved = fixture(IntegrationExample.Registered, `mcp-${serverId}`, { serverId,
    kind: AdministrationExample.Hosted, registeredBy: AccessRole.Admin,
    locator: `ghcr.io/elewa/test@sha256:${'a'.repeat(64)}`,
    installation: { attemptId: 1, platform: 'linux/amd64',
      upstream: { host: 'api.github.com', port: 443 } } });
  await append({ ...saved, id: commandId, commandId });
  await runner.run(mcpCatalogue);
  const url = `/api/org/integrations/changes/${commandId}`;
  const response = await app.inject({ url, headers: headers(AdministrationExample.AdminSubject) });
  assert.equal(response.statusCode, 200);
  const jsonCheck = expect(messageObjectSchema.parse(response.json()));
  jsonCheck.toMatchObject({ status: AdministrationExample.Applied,
    operation: AdministrationExample.Register, serverId });
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain('generation');
}
it('resolves a hosted original id as registration rather than publication', keepsHostedChangeSeparate);

/** Identify the stream that carries hosted installation history. */
function hostedHistorySubject(commandId: string)
{
  const hash = createHash('sha256');
  hash.update(JSON.stringify([AdministrationExample.Silo, commandId]));
  return `mcp-${hash.digest('hex')}`;
}

/** Recover a saved publication when the hosted history cannot be read. */
async function failsHostedHistoryRead()
{
  const appendIntent = await publicationRequest();
  assert.equal((await app.inject(appendIntent)).statusCode, 200);
  await runner.run(mcpCatalogue);

  const readStream = nats.store.readStream.bind(nats.store);

  /** Simulate a failed hosted history read without affecting other streams. */
  async function* failHostedHistory(subject: string, fromSequence?: number,
    deadline?: number, includeConversationCloses?: boolean)
  {
    if (subject === hostedHistorySubject('publish-odoo')) {
      throw new Error('hosted history unavailable');
    }
    yield* readStream(subject, fromSequence, deadline, includeConversationCloses);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(failHostedHistory);

  const response = await app.inject({ url: '/api/org/integrations/changes/publish-odoo',
    headers: headers(AdministrationExample.AdminSubject) });
  assert.equal(response.statusCode, 200);
  const jsonCheck = expect(messageObjectSchema.parse(response.json()));
  jsonCheck.toMatchObject({ status: IntegrationExample.Applying, changeRef: 'publish-odoo' });
}
it('reads a saved publication status when hosted history is unavailable', failsHostedHistoryRead);

/** Keep failure details private when neither source can confirm the result. */
async function returnsFixedUnknownWhenBothStatusReadsFail()
{
  const readStream = nats.store.readStream.bind(nats.store);

  /** Simulate a failed hosted history read without affecting other streams. */
  async function* failHostedHistory(subject: string, fromSequence?: number,
    deadline?: number, includeConversationCloses?: boolean)
  {
    if (subject === hostedHistorySubject('both-reads-fail')) {
      throw new Error('hosted history secret');
    }
    yield* readStream(subject, fromSequence, deadline, includeConversationCloses);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(failHostedHistory);
  const querySpy = vi.spyOn(dbs.queue, 'query');
  querySpy.mockRejectedValue(new Error('publication query secret'));

  const response = await app.inject({ url: '/api/org/integrations/changes/both-reads-fail',
    headers: headers(AdministrationExample.AdminSubject) });
  assert.equal(response.statusCode, 200);
  const jsonCheck = expect(messageObjectSchema.parse(response.json()));
  jsonCheck.toEqual({ status: IntegrationExample.Unconfirmed, stage: AdministrationExample.Read,
    reason: IntegrationExample.Unavailable });
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain(AdministrationExample.Secret);
}
it('returns a fixed Unknown result when hosted and publication reads fail',
  returnsFixedUnknownWhenBothStatusReadsFail);
