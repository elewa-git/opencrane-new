/** @file Recover the original integration policy, review and publication across retries and replay. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { setTimeout as delay } from 'node:timers/promises';
import https from 'node:https';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { reviewToolPolicy } from '@opencrane/tools-review/policy';
import { history } from '@opencrane/event-store/event-history';
import { createLogger } from '@opencrane/observability';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { messageObjectSchema } from '@opencrane/protocol-json';
import type { ToolModeCommand } from '@opencrane/protocol-tools-policy/types';

import { buildServer } from '../../../src/server.ts';
import {
  AccessRole, ActorId, SharedEvent, WorkStatus, MessageField, GrantResource, HttpMethod,
} from '../../conversations/examples.ts';
import { IntegrationExample } from './support/examples.ts';
import { readMissing, readFailure } from './support/access-replies.ts';
import { savedChange, reviewPosition } from './support/change-replies.ts';

const duplicateWindowNanos = 100_000_000;
const pastDuplicateWindowMs = 150;

const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let auth: ReturnType<typeof memberAuthorisation>;
let runner: ProjectionRunner;
let counter = 0;
let logs = '';

/** Keep the application log available for the private field check. */
function writeLog(line: string)
{
  logs += line;
}
const logDestination = { write: writeLog };
const definition = '{"name":"read","description":"PRIVATE-CANARY","inputSchema":{"type":"object"}}';
const revision = losslessJson(definition).digest;
const review = { action: IntegrationExample.Description, consequence: 'Return a record',
  targetArgument: 'id', fields: ['id'], stepUp: false };
const tool = { name: 'read', definition, revision, reviewed: false, costCents: 0, review };
const command = { commandId: IntegrationExample.Original, expectedSequence: 0,
  connectionId: 'installed-fixture',
  toolName: 'read', toolRevision: revision, mode: IntegrationExample.Allow };

/** Save the next fixture record and optionally apply it to the permission service. */
async function append(stream: string, type: string, data: EventPayload, apply = true)
{
  const record = { ...event(`change-${++counter}`, stream, type), silo: IntegrationExample.Silo, data,
    time: new Date().toISOString(), principal: { kind: MessageField.Human, id: ActorId.Owner } };
  const saved = { event: record, expectedSequence: await nats.store.head(stream) };
  assert.equal((await nats.store.append(saved)).status, WorkStatus.Appended);
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(dbs.queue));
  }
  return record;
}

/** Give the caller a recorded role before the first command. */
async function join(memberId: string = AccessRole.Admin, role: string = AccessRole.Admin)
{
  const data = { memberId, role, email: `${memberId}@example.test`, displayName: memberId,
    invitationId: `invite-${memberId}` };
  await append(`member-${memberId}`, SharedEvent.MemberJoined, data);
}

/** Use the test session subject as the member identifier. */
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

/** Fail immediately on any unexpected outside action during a read. */
function unexpected(): never
{
  throw new Error('Unexpected outside work');
}

/** Start a local event store, permission service and database for the HTTP routes. */
async function initialise()
{
  nats = await natsFixture();
  const info = await nats.connection.request('$JS.API.STREAM.INFO.EVENTS');
  const configuration = z.object({ config: messageObjectSchema });
  const parsed = configuration.parse(info.json());
  const updated = { ...parsed.config, duplicate_window: duplicateWindowNanos };
  const encoder = new TextEncoder();
  const bytes = encoder.encode(JSON.stringify(updated));
  const response = await nats.connection.request('$JS.API.STREAM.UPDATE.EVENTS', bytes);
  const result = messageObjectSchema.parse(response.json());
  assert.equal(result['error'], undefined);
  fga = await openfga();
  dbs = await databases();
  const binding = await createStore(fga.apiUrl, IntegrationExample.Silo);
  auth = memberAuthorisation(binding);
  await join(ActorId.Owner, ActorId.Owner);
  await join();
  const logger = createLogger('changes-test', { level: 'silent' });
  runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader, logger);
  await runner.initialise(mcpCatalogue);
  const catalogue = { rows: unexpected, tools: unexpected };
  const integrations = { silo: IntegrationExample.Silo, store: nats.store, binding, feed: { memberId },
    catalogue };
  vi.stubEnv('LOG_LEVEL', 'info');
  const options = { integrations, logDestination };
  app = buildServer(config, options);
  vi.unstubAllEnvs();
  const registration = { serverId: IntegrationExample.Server, kind: IntegrationExample.Remote,
    locator: 'https://fixture.example.test/PRIVATE-CANARY', registeredBy: ActorId.Owner };
  await append(IntegrationExample.ServerStream, IntegrationExample.Registered, registration);
  await discover(tool);
  const policy = await readToolPolicy(nats.store, IntegrationExample.Silo, IntegrationExample.Server);
  const choice = { name: 'read', revision, reviewDigest: toolReviewDigest(tool),
    mode: IntegrationExample.Block };
  const input = { commandId: 'review', expectedSequence: policy.sequence,
    policyRevision: policy.policyRevision, catalogueDigest: policy.catalogue!.schemaDigest,
    connectionId: command.connectionId, accountMode: IntegrationExample.NoAccount, tools: [choice] };
  assert.equal((await reviewToolPolicy(nats.store, binding, AccessRole.Admin,
    IntegrationExample.Server, input)).status, WorkStatus.Appended);
  command.expectedSequence = await nats.store.head(IntegrationExample.ServerStream);
}

/** Record the exact tool declaration supplied by discovery. */
async function discover(declaration: typeof tool)
{
  const captured = Date.now();
  const tools = [declaration];
  const data = { serverId: IntegrationExample.Server, toolCount: 1, connectionId: command.connectionId,
    accountMode: IntegrationExample.NoAccount, tools, schemaDigest: catalogueDigest(tools),
    checkedAt: new Date(captured).toISOString(), expiresAt: new Date(captured + 300_000).toISOString() };
  await append(IntegrationExample.ServerStream, 'mcp.server_discovered', data);
}

/** Release the Server and all disposable services after the final case. */
async function close()
{
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
beforeAll(initialise, 120_000);
afterAll(close);

/** Sign a fresh session for the chosen acting member and browser origin. */
function headers(actor: string = AccessRole.Admin, orgId: string = IntegrationExample.Organisation)
{
  const session = { sub: actor, orgId, roles: [], authTime: 1790856000, exp: 2000000000 };
  return { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
}

/** Read the selected integration as the signed-in member. */
function get(changeRef: string = IntegrationExample.Original,
  serverId: string = IntegrationExample.Server, actor: string = AccessRole.Admin,
  orgId: string = IntegrationExample.Organisation)
{
  const url = `/api/org/integrations/${serverId}/changes/${changeRef}`;
  const request = { url, headers: headers(actor, orgId) };
  return app.inject(request);
}

/** Send a signed command through the same route as the access editor. */
function post(payload: ToolModeCommand = command, actor: string = AccessRole.Admin)
{
  const request = { method: HttpMethod.Write, url: '/api/org/integrations/fixture/tools',
    headers: headers(actor), payload };
  return app.inject(request);
}

/** Recover the saved policy after the catalogue and mode have both changed. */
async function recoversOriginal()
{
  const appendEvent = nats.store.append.bind(nats.store);
  async function loseReply(input: Parameters<typeof appendEvent>[0]): Promise<never>
  {
    await appendEvent(input);
    throw new Error('PRIVATE-CANARY');
  }
  const lost = vi.spyOn(nats.store, 'append');
  lost.mockImplementation(loseReply);
  try {
    assert.equal((await post()).statusCode, 503);
  } finally {
    lost.mockRestore();
  }
  const original = await nats.store.readEvent(await nats.store.head(IntegrationExample.ServerStream));
  assert.equal(original.event.type, 'mcp.tool_mode_set');
  await readToolPolicy(nats.store, IntegrationExample.Silo, IntegrationExample.Server);
  const receipt = { changeRef: IntegrationExample.Original, eventId: original.event.id,
    recordedAt: original.event.time, sequence: original.sequence, serverId: IntegrationExample.Server,
    connectionId: command.connectionId, toolRevision: revision, mode: IntegrationExample.Allow,
      setBy: AccessRole.Admin };
  const next = { ...command, commandId: 'later', expectedSequence: original.sequence,
    mode: IntegrationExample.Block };
  const later = await post(next);
  assert.equal(later.statusCode, 200);
  const jsonCheck = expect(savedChange(later));
  jsonCheck.toMatchObject({ receipt: { changeRef: 'later', mode: IntegrationExample.Block } });
  const changedDefinition = definition.replace('PRIVATE-CANARY', 'PRIVATE-CANARY-CHANGED');
  const changed = { ...tool, definition: changedDefinition,
    revision: losslessJson(changedDefinition).digest };
  await discover(changed);
  await delay(pastDuplicateWindowMs);
  const before = await nats.store.head();
  const recovered = await get();
  assert.equal(recovered.statusCode, 200);
  assert.equal(recovered.headers['cache-control'], 'no-store');
  const jsonCheckAgain = expect(savedChange(recovered));
  jsonCheckAgain.toEqual({ status: WorkStatus.Appended, receipt, availability: {
    status: IntegrationExample.Unavailable, reason: IntegrationExample.NeedsAssistant,
      policy: IntegrationExample.Unavailable,
    sequence: before } });
  const retried = await post();
  assert.equal(retried.statusCode, 200);
  const repeatedReply = expect(savedChange(retried));
  repeatedReply.toMatchObject({ receipt, policy: { tools: [{ mode: IntegrationExample.Block }] } });
  await runner.rebuild(mcpCatalogue);
  const responseCheck = expect(savedChange(await get()));
  responseCheck.toEqual(savedChange(recovered));
  assert.equal(await nats.store.head(), before);
  const changedMode = { ...command, mode: IntegrationExample.Ask };
  assert.equal((await post(changedMode)).statusCode, 409);
  assert.equal((await post(command, ActorId.Owner)).statusCode, 409);
  const changedPosition = { ...command, expectedSequence: before };
  assert.equal((await post(changedPosition)).statusCode, 409);
  const stale = { ...command, commandId: 'stale', expectedSequence: before };
  assert.equal((await post(stale)).statusCode, 409);
  const responseCheckAgain = expect(readMissing(await get('stale')));
  responseCheckAgain.toEqual({ status: IntegrationExample.Unconfirmed });
  const retriedResult = savedChange(retried);
  const retriedReceipt = retriedResult.receipt;
  const stringifyCheck = expect(recovered.body + JSON.stringify(retriedReceipt) + logs);
  stringifyCheck.not.toContain('PRIVATE-CANARY');
}
it('recovers a lost save after mode and catalogue changes, dedup expiry and replay', recoversOriginal);

/** Associate the next review with the current catalogue revision. */
async function reviewCommand(commandId: string)
{
  const policy = await readToolPolicy(nats.store, IntegrationExample.Silo, IntegrationExample.Server);
  const choice = { name: 'read', revision: policy.tools[0]!.revision,
    reviewDigest: toolReviewDigest(policy.catalogue!.tools![0]!), mode: IntegrationExample.Block };
  return { commandId, expectedSequence: policy.sequence, policyRevision: policy.policyRevision,
    catalogueDigest: policy.catalogue!.schemaDigest, connectionId: command.connectionId,
    accountMode: IntegrationExample.NoAccount, tools: [choice] };
}

/** Send the signed review as an administrator. */
function postReview(payload: Awaited<ReturnType<typeof reviewCommand>>, actor: string = AccessRole.Admin)
{
  const request = { method: HttpMethod.Write, url: '/api/org/integrations/fixture/review',
    headers: headers(actor), payload };
  return app.inject(request);
}

/** Check that a later review cannot replace the earlier receipt. */
async function recoversOriginalReview()
{
  await discover(tool);
  const input = await reviewCommand(IntegrationExample.Review);
  const grant = { resourceType: GrantResource.ToolServer, resourceId: IntegrationExample.Server,
    granteeKind: AccessRole.Member, granteeId: AccessRole.Admin, grantedBy: ActorId.Owner };
  await append('grant-mcp_server-fixture', SharedEvent.GrantGiven, grant, false);
  const appendEvent = nats.store.append.bind(nats.store);
  async function loseReply(input: Parameters<typeof appendEvent>[0]): Promise<never>
  {
    await appendEvent(input);
    throw new Error('PRIVATE-CANARY');
  }
  const lost = vi.spyOn(nats.store, 'append');
  lost.mockImplementation(loseReply);
  try {
    assert.equal((await postReview(input)).statusCode, 503);
  } finally {
    lost.mockRestore();
  }
  const original = await nats.store.readEvent(await nats.store.head(IntegrationExample.ServerStream));
  assert.equal(original.event.type, 'mcp.server_reviewed');
  assert.ok(original.sequence > input.expectedSequence + 1);
  const receipt = { changeRef: input.commandId, eventId: original.event.id,
    recordedAt: original.event.time, sequence: original.sequence, serverId: IntegrationExample.Server,
    connectionId: input.connectionId, catalogueDigest: input.catalogueDigest,
    policyRevision: input.policyRevision, reviewRevision: original.sequence, reviewedBy: AccessRole.Admin };
  const changedDefinition = definition.replace('PRIVATE-CANARY', 'PRIVATE-CANARY-NEW-REVIEW');
  const changed = { ...tool, definition: changedDefinition,
    revision: losslessJson(changedDefinition).digest };
  await discover(changed);
  const laterInput = await reviewCommand('review-later');
  await append('grant-mcp_server-fixture', SharedEvent.GrantGiven, grant, false);
  const later = await postReview(laterInput);
  assert.equal(later.statusCode, 200);
  const jsonCheck = expect(savedChange(later));
  jsonCheck.toMatchObject({ status: WorkStatus.Appended, receipt: {
    changeRef: 'review-later', catalogueDigest: laterInput.catalogueDigest } });
  const laterSequence = await nats.store.head(IntegrationExample.ServerStream);
  const jsonCheckAgain = expect(savedChange(later));
  jsonCheckAgain.toMatchObject({ sequence: laterSequence,
    receipt: { sequence: laterSequence, reviewRevision: laterSequence } });
  assert.ok(laterSequence > laterInput.expectedSequence + 1);
  await delay(pastDuplicateWindowMs);
  await app.close();
  const catalogue = { rows: unexpected, tools: unexpected };
  const integrations = { silo: IntegrationExample.Silo, store: nats.store, binding: auth.binding,
    feed: { memberId }, catalogue };
  const options = { integrations, logDestination };
  app = buildServer(config, options);
  await runner.rebuild(mcpCatalogue);
  const before = await nats.store.head();
  const recovered = await get(input.commandId);
  assert.equal(recovered.statusCode, 200);
  assert.equal(recovered.headers['cache-control'], 'no-store');
  const recoveredReply = expect(savedChange(recovered));
  recoveredReply.toEqual({ status: WorkStatus.Appended, receipt, availability: {
    status: IntegrationExample.Unavailable, reason: IntegrationExample.NeedsAssistant,
      policy: IntegrationExample.Unavailable,
    sequence: laterSequence } });
  const retried = await postReview(input);
  assert.equal(retried.statusCode, 200);
  const repeatedReply = expect(savedChange(retried));
  repeatedReply.toEqual({ status: WorkStatus.Appended, sequence: original.sequence, receipt });
  const changedPayload = { ...input, catalogueDigest: 'f'.repeat(64) };
  assert.equal((await postReview(changedPayload)).statusCode, 409);
  assert.equal((await postReview(input, ActorId.Owner)).statusCode, 409);
  const changedPosition = { ...input, expectedSequence: before };
  assert.equal((await postReview(changedPosition)).statusCode, 409);
  const stale = { ...input, commandId: 'review-stale', expectedSequence: laterSequence };
  assert.equal((await postReview(stale)).statusCode, 409);
  const responseCheck = expect(readMissing(await get(stale.commandId)));
  responseCheck.toEqual({ status: IntegrationExample.Unconfirmed });
  assert.equal(await nats.store.head(), before);
  const logsCheck = expect(recovered.body + retried.body + later.body + logs);
  logsCheck.not.toContain('PRIVATE-CANARY');
}
it('recovers the first review after a lost reply, later review, restart and replay',
  recoversOriginalReview);

type PublicationInput = { commandId: string; expectedSequence: number; reviewRevision: number };

/** Request publication against a known review revision. */
function postPublication(payload: PublicationInput, actor: string = AccessRole.Admin)
{
  const request = { method: HttpMethod.Write, url: '/api/org/integrations/fixture/publication',
    headers: headers(actor), payload };
  return app.inject(request);
}

/** Interleave grant changes before testing the publication receipt. */
async function preparePublication(commandId: string)
{
  const input = await reviewCommand(`${commandId}-review`);
  const grant = { resourceType: GrantResource.ToolServer, resourceId: IntegrationExample.Server,
    granteeKind: AccessRole.Member, granteeId: AccessRole.Admin, grantedBy: ActorId.Owner };
  await append('grant-mcp_server-fixture', SharedEvent.GrantGiven, grant, false);
  const response = await postReview(input);
  assert.equal(response.statusCode, 200);
  const sequence = reviewPosition(response);
  assert.ok(sequence > input.expectedSequence + 1);
  await append('grant-mcp_server-fixture', SharedEvent.GrantGiven, grant, false);
  return { commandId, expectedSequence: sequence, reviewRevision: sequence };
}

/** Recover the first publication even after a withdrawal and restart. */
async function recoversOriginalPublication()
{
  const input = await preparePublication(IntegrationExample.Publication);
  const appendEvent = nats.store.append.bind(nats.store);
  async function loseReply(input: Parameters<typeof appendEvent>[0]): Promise<never>
  {
    await appendEvent(input);
    throw new Error('PRIVATE-CANARY');
  }
  const lost = vi.spyOn(nats.store, 'append');
  lost.mockImplementation(loseReply);
  try {
    assert.equal((await postPublication(input)).statusCode, 503);
  } finally {
    lost.mockRestore();
  }
  const original = await nats.store.readEvent(await nats.store.head(IntegrationExample.ServerStream));
  assert.equal(original.event.type, IntegrationExample.Published);
  assert.ok(original.sequence > input.expectedSequence + 1);
  const fragment = z.object({ fragmentDigest: z.string() });
  const data = fragment.parse(original.event.data);
  const receipt = { changeRef: input.commandId, eventId: original.event.id,
    recordedAt: original.event.time, sequence: original.sequence, serverId: IntegrationExample.Server,
    reviewRevision: input.reviewRevision, fragmentDigest: data.fragmentDigest,
      publishedBy: AccessRole.Admin };
  const withdrawal = { serverId: IntegrationExample.Server, unpublishedBy: AccessRole.Admin };
  await append(IntegrationExample.ServerStream, IntegrationExample.Unpublished, withdrawal);
  const changedDefinition = definition.replace('PRIVATE-CANARY', 'PRIVATE-CANARY-PUBLISHED');
  const changed = { ...tool, definition: changedDefinition,
    revision: losslessJson(changedDefinition).digest };
  await discover(changed);
  const laterInput = await preparePublication('publication-later');
  const later = await postPublication(laterInput);
  assert.equal(later.statusCode, 200);
  const laterSequence = await nats.store.head(IntegrationExample.ServerStream);
  assert.ok(laterSequence > laterInput.expectedSequence + 1);
  await delay(pastDuplicateWindowMs);
  await app.close();
  const catalogue = { rows: unexpected, tools: unexpected };
  const integrations = { silo: IntegrationExample.Silo, store: nats.store, binding: auth.binding,
    feed: { memberId }, catalogue };
  const options = { integrations, logDestination };
  app = buildServer(config, options);
  await runner.rebuild(mcpCatalogue);
  const before = await nats.store.head();
  const recovered = await get(input.commandId);
  assert.equal(recovered.statusCode, 200);
  assert.equal(recovered.headers['cache-control'], 'no-store');
  const jsonCheck = expect(savedChange(recovered));
  jsonCheck.toEqual({ status: WorkStatus.Appended, receipt, availability: {
    status: IntegrationExample.Unavailable, reason: IntegrationExample.NeedsAssistant,
      policy: IntegrationExample.Unavailable,
    sequence: laterSequence } });
  const jsonCheckAgain = expect(savedChange(later));
  jsonCheckAgain.toMatchObject({ status: WorkStatus.Appended, sequence: laterSequence,
    receipt: { changeRef: laterInput.commandId, sequence: laterSequence,
      reviewRevision: laterInput.reviewRevision } });
  const retried = await postPublication(input);
  assert.equal(retried.statusCode, 200);
  const repeatedReply = expect(savedChange(retried));
  repeatedReply.toEqual({ status: WorkStatus.Appended, sequence: original.sequence, receipt });
  const changedPayload = { ...input, reviewRevision: laterInput.reviewRevision };
  assert.equal((await postPublication(changedPayload)).statusCode, 409);
  assert.equal((await postPublication(input, ActorId.Owner)).statusCode, 409);
  const changedPosition = { ...input, expectedSequence: before };
  assert.equal((await postPublication(changedPosition)).statusCode, 409);
  const stale = { ...input, commandId: 'publication-stale' };
  assert.equal((await postPublication(stale)).statusCode, 409);
  const responseCheck = expect(readMissing(await get(stale.commandId)));
  responseCheck.toEqual({ status: IntegrationExample.Unconfirmed });
  const responseCheckAgain = expect(readMissing(await get(input.commandId, IntegrationExample.Server,
    ActorId.Owner)));
  responseCheckAgain.toEqual({ status: IntegrationExample.Unconfirmed });
  assert.equal(await nats.store.head(), before);
  const logsCheck = expect(recovered.body + retried.body + later.body + logs);
  logsCheck.not.toContain('PRIVATE-CANARY');
}
it('recovers the first publication after withdrawal, changes, restart and replay',
  recoversOriginalPublication);

async function rejectsForgedPublications()
{
  const rows = await history(nats.store, IntegrationExample.ServerStream, IntegrationExample.Silo);
  function isPublication(row: typeof rows[number])
  {
    return row.event.id === IntegrationExample.Publication;
  }
  const saved = rows.find(isPublication)!;
  const data = messageObjectSchema.parse(saved.event.data);
  const patches = [{ subject: 'mcp-other' }, { silo: IntegrationExample.Other }, { id: 'different' },
    { commandId: 'different' }, { type: IntegrationExample.Unpublished }, { source: 'untrusted' },
    { principal: { kind: MessageField.System, id: AccessRole.Admin } },
    { principal: { kind: MessageField.Human, id: ActorId.Owner } },
    { data: { ...data, publishedBy: ActorId.Owner } }, { data: { ...data,
      serverId: IntegrationExample.Other } },
    { data: { ...data, commandId: 'different' } },
    { data: { ...data, fragmentDigest: 'PRIVATE-CANARY' } },
    { data: { serverId: IntegrationExample.Server, publishedBy: AccessRole.Admin } }];
  for (const patch of patches) {
    const substituted = { ...saved, event: { ...saved.event, ...patch } };
    const originalRead = nats.store.readStream.bind(nats.store);
    async function* replace(stream: string, from?: number, deadline?: number)
    {
      if (stream === IntegrationExample.ServerStream) {
        yield substituted;
        return;
      }
      yield* originalRead(stream, from, deadline);
    }
    const spy = vi.spyOn(nats.store, 'readStream');
    spy.mockImplementation(replace);
    try {
      const response = await get(IntegrationExample.Publication);
      const jsonCheck = expect(readMissing(response));
      jsonCheck.toEqual({ status: IntegrationExample.Unconfirmed });
      const logsCheck = expect(response.body + logs);
      logsCheck.not.toContain('PRIVATE-CANARY');
    } finally {
      spy.mockRestore();
    }
  }
  const responseCheck = expect(readMissing(await get(IntegrationExample.Publication,
    IntegrationExample.Other)));
  responseCheck.toEqual({ status: IntegrationExample.Unconfirmed });
}
it('refuses forged publication identities, payloads and legacy publication records',
  rejectsForgedPublications);

async function rejectsConflictingPublications()
{
  const rows = await history(nats.store, IntegrationExample.ServerStream, IntegrationExample.Silo);
  function isPublication(row: typeof rows[number])
  {
    return row.event.id === IntegrationExample.Publication;
  }
  const saved = rows.find(isPublication)!;
  const publication = z.object({ commandId: z.string(), expectedSequence: z.number(),
    reviewRevision: z.number() });
  const data = publication.parse(saved.event.data);
  const conflicting = { ...saved, sequence: rows.at(-1)!.sequence + 1,
    event: { ...saved.event, source: 'untrusted' } };
  const read = nats.store.readStream.bind(nats.store);
  async function* conflict(stream: string, from?: number, deadline?: number)
  {
    yield* read(stream, from, deadline);
    if (stream === IntegrationExample.ServerStream) {
      yield conflicting;
    }
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(conflict);
  try {
    const responseCheck = expect(readMissing(await get(IntegrationExample.Publication)));
    responseCheck.toEqual({ status: IntegrationExample.Unconfirmed });
    assert.equal((await postPublication(data)).statusCode, 409);
  } finally {
    spy.mockRestore();
  }
}
it('cannot confirm conflicting evidence for the same publication reference',
  rejectsConflictingPublications);

async function rejectsForgedReviews()
{
  const rows = await history(nats.store, IntegrationExample.ServerStream, IntegrationExample.Silo);
  function isReview(row: typeof rows[number])
  {
    return row.event.id === IntegrationExample.Review;
  }
  const saved = rows.find(isReview)!;
  const originalData = messageObjectSchema.parse(saved.event.data);
  const patches = [{ subject: 'mcp-other' }, { silo: IntegrationExample.Other }, { id: 'different' },
    { commandId: 'different' }, { type: IntegrationExample.Published }, { source: 'untrusted' },
    { principal: { kind: MessageField.System, id: AccessRole.Admin } },
    { principal: { kind: MessageField.Human, id: ActorId.Owner } },
    { data: { ...originalData, reviewedBy: ActorId.Owner } },
    { data: { ...originalData, serverId: IntegrationExample.Other } },
    { data: { ...originalData, catalogueDigest: 'invalid' } }];
  for (const patch of patches) {
    const substituted = { ...saved, event: { ...saved.event, ...patch } };
    const originalRead = nats.store.readStream.bind(nats.store);
    async function* replace(stream: string, from?: number, deadline?: number)
    {
      if (stream === IntegrationExample.ServerStream) {
        yield substituted;
        return;
      }
      yield* originalRead(stream, from, deadline);
    }
    const spy = vi.spyOn(nats.store, 'readStream');
    spy.mockImplementation(replace);
    try {
      const responseCheck = expect(readMissing(await get(IntegrationExample.Review)));
      responseCheck.toEqual({ status: IntegrationExample.Unconfirmed });
    } finally {
      spy.mockRestore();
    }
  }
  const responseCheck = expect(readMissing(await get(IntegrationExample.Review, IntegrationExample.Other)));
  responseCheck.toEqual({ status: IntegrationExample.Unconfirmed });
}
it('does not confirm a review from a different operation, stream, source or actor',
  rejectsForgedReviews);

/** Hide receipts owned by another actor, organisation or integration. */
async function rejectsUnrelatedReferences()
{
  for (const [reference, server, actor, org] of [
    ['missing', IntegrationExample.Server, AccessRole.Admin, IntegrationExample.Organisation],
      [IntegrationExample.Review, IntegrationExample.Server, ActorId.Owner, IntegrationExample.Organisation],
    [IntegrationExample.Original, IntegrationExample.Other, AccessRole.Admin,
      IntegrationExample.Organisation], [IntegrationExample.Original, IntegrationExample.Server,
      ActorId.Owner, IntegrationExample.Organisation],
  ]) {
    const response = await get(reference, server, actor, org);
    assert.equal(response.statusCode, 200);
    const jsonCheck = expect(readMissing(response));
    jsonCheck.toEqual({ status: IntegrationExample.Unconfirmed });
  }
  assert.equal((await get(IntegrationExample.Original, IntegrationExample.Server, AccessRole.Admin,
    IntegrationExample.Other)).statusCode, 403);
  const rows = await history(nats.store, IntegrationExample.ServerStream, IntegrationExample.Silo);
  const saved = rows.find(isOriginal)!;
  for (const patch of [{ subject: 'mcp-other' }, { silo: IntegrationExample.Other },
    { principal: { kind: MessageField.System, id: AccessRole.Admin } }, { id: 'different' },
    { source: 'untrusted' }, { commandId: 'different' },
    { data: { serverId: IntegrationExample.Server, connectionId: command.connectionId, toolName: 'read',
      toolRevision: revision, mode: IntegrationExample.Allow, setBy: ActorId.Owner } }]) {
    const substituted = { ...saved, event: { ...saved.event, ...patch } };
    const originalRead = nats.store.readStream.bind(nats.store);
    async function* replace(stream: string, from?: number, deadline?: number)
    {
      if (stream === IntegrationExample.ServerStream) {
        yield substituted;
        return;
      }
      yield* originalRead(stream, from, deadline);
    }
    const spy = vi.spyOn(nats.store, 'readStream');
    spy.mockImplementation(replace);
    try {
      const responseCheck = expect(readMissing(await get()));
      responseCheck.toEqual({ status: IntegrationExample.Unconfirmed });
    } finally {
      spy.mockRestore();
    }
  }
}

/** Find the event written for the initial policy change. */
function isOriginal(row: Awaited<ReturnType<typeof history>>[number])
{
  return row.event.commandId === IntegrationExample.Original;
}
it('never confirms missing, wrong-operation, foreign or unverified references', rejectsUnrelatedReferences);

/** Recheck permission after the application loads the saved policy. */
async function accessAfterLoading(change: string, failed: boolean, reference: string)
{
  await join();
  const read = nats.store.readStream.bind(nats.store);
  let checks = 0;
  let pending: Awaited<ReturnType<typeof append>> | undefined;
  let appendingChange = false;
  async function* intercepted(stream: string, from?: number, deadline?: number)
  {
    if (stream === IntegrationExample.AdminStream && !appendingChange) {
      checks++;
    }
    if (stream === IntegrationExample.ServerStream) {
      assert.equal(checks, 0);
      appendingChange = true;
      if (change === IntegrationExample.Removed) {
        const data = { memberId: AccessRole.Admin, removedBy: ActorId.Owner };
        pending = await append(IntegrationExample.AdminStream, IntegrationExample.MemberRemoved, data,
          false);
      } else if (change === IntegrationExample.Demoted) {
        const data = { memberId: AccessRole.Admin, previousRole: AccessRole.Admin,
          newRole: AccessRole.Member, changedBy: ActorId.Owner };
        pending = await append(IntegrationExample.AdminStream, SharedEvent.MemberRoleChanged, data, false);
      }
      appendingChange = false;
      if (failed) {
        throw new Error('PRIVATE-CANARY');
      }
    }
    yield* read(stream, from, deadline);
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(intercepted);
  const permission = vi.spyOn(auth, 'check');
  if (change === IntegrationExample.Outage) {
    const unavailable = { allowed: false as const, status: IntegrationExample.Unavailable,
      error: new Error('PRIVATE-CANARY') };
    permission.mockResolvedValue(unavailable);
  }
  try {
    const response = await get(reference);
    assert.equal(response.statusCode, change === IntegrationExample.Outage || change === IntegrationExample.Unchanged ? 503 : 403);
    assert.equal(checks, 1);
    const logsCheck = expect(response.body + logs);
    logsCheck.not.toContain('PRIVATE-CANARY');
  } finally {
    spy.mockRestore();
    permission.mockRestore();
    if (pending) {
      await auth.handler.handle(pending, pgDb(dbs.queue));
    }
    await join();
  }
}

/** Check access changes during a successful history read. */
async function successfulLoading(change: string)
{
  for (const reference of [IntegrationExample.Original, IntegrationExample.Review,
    IntegrationExample.Publication]) {
    await accessAfterLoading(change, false, reference);
  }
}

/** Keep a permission refusal even if the history read fails. */
async function failedLoading(change: string)
{
  for (const reference of [IntegrationExample.Original, IntegrationExample.Review,
    IntegrationExample.Publication]) {
    await accessAfterLoading(change, true, reference);
  }
}
it.each([IntegrationExample.Removed, IntegrationExample.Demoted,
  IntegrationExample.Outage])('checks %s access after successful loading',
  successfulLoading);
it.each([IntegrationExample.Removed, IntegrationExample.Demoted, IntegrationExample.Outage,
  IntegrationExample.Unchanged])('checks %s access after failed loading',
  failedLoading);

/** Prohibit writes, network calls and broad history reads during receipt lookup. */
async function readsWithoutEffects()
{
  const read = nats.store.readStream.bind(nats.store);
  const realNow = performance.now.bind(performance);
  let offset = 0;
  let checks = 0;
  function now()
  {
    return realNow() + offset;
  }
  async function* slow(stream: string, from?: number, deadline?: number)
  {
    assert.doesNotMatch(stream, /conversation|participation|\*/u);
    if (stream === IntegrationExample.AdminStream) {
      checks++;
      assert.equal(offset, 2500);
    }
    yield* read(stream, from, deadline);
    if (stream === IntegrationExample.ServerStream) {
      offset = 2500;
    }
  }
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);
  const streams = vi.spyOn(nats.store, 'readStream');
  streams.mockImplementation(slow);
  const writes = vi.spyOn(nats.store, 'append');
  writes.mockImplementation(unexpected);
  const positions = vi.spyOn(nats.store, 'head');
  positions.mockImplementation(unexpected);
  const fetches = vi.spyOn(globalThis, 'fetch');
  fetches.mockImplementation(unexpected);
  const requests = vi.spyOn(https, 'request');
  requests.mockImplementation(unexpected);
  try {
    for (const reference of [IntegrationExample.Original, IntegrationExample.Review,
      IntegrationExample.Publication]) {
      offset = 0;
      checks = 0;
      const response = await get(reference);
      assert.equal(response.statusCode, 200);
      const jsonCheck = expect(savedChange(response));
      jsonCheck.toMatchObject({ status: WorkStatus.Appended });
      assert.equal(checks, 1);
    }
    const writesCheck = expect(writes);
    writesCheck.not.toHaveBeenCalled();
    const positionsCheck = expect(positions);
    positionsCheck.not.toHaveBeenCalled();
    const fetchesCheck = expect(fetches);
    fetchesCheck.not.toHaveBeenCalled();
    const requestsCheck = expect(requests);
    requestsCheck.not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
    streams.mockRestore();
    writes.mockRestore();
    positions.mockRestore();
    fetches.mockRestore();
    requests.mockRestore();
  }
}
it('loads slow history before one access check and performs no outside work', readsWithoutEffects);

/** Stop the lookup when the history deadline expires. */
async function refusesExpiredHistory()
{
  const read = nats.store.readStream.bind(nats.store);
  const realNow = performance.now.bind(performance);
  let offset = 0;
  let checks = 0;
  function now()
  {
    return realNow() + offset;
  }
  async function* expired(stream: string, from?: number, deadline?: number)
  {
    if (stream === IntegrationExample.AdminStream) {
      checks++;
      assert.equal(offset, 10_001);
    }
    if (stream === IntegrationExample.ServerStream) {
      assert.ok(deadline !== undefined && deadline > realNow());
      assert.ok(deadline <= realNow() + 10_000);
    }
    yield* read(stream, from, deadline);
    if (stream === IntegrationExample.ServerStream) {
      offset = 10_001;
    }
  }
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);
  const streams = vi.spyOn(nats.store, 'readStream');
  streams.mockImplementation(expired);
  try {
    const response = await get(IntegrationExample.Publication);
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(readFailure(response));
    jsonCheck.toEqual({ status: IntegrationExample.Unavailable });
    assert.equal(checks, 1);
  } finally {
    clock.mockRestore();
    streams.mockRestore();
  }
}
it('limits publication history loading and still checks access after expiry', refusesExpiredHistory);
