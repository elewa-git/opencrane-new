/** @file Exercise profile selection, clearance and the assistants allowed to use the chosen account. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import * as models from '@opencrane/tools-instances/commands';
import * as custody from '@opencrane/secrets/connection-custody';
import { pgDb } from '@opencrane/projections/postgres';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { changePersonalConnection } from '@opencrane/models/bearer-connections';
import { buildServer } from '../../../src/server.ts';
import {
  shortDuplicateWindowFixture, waitForDuplicateWindow,
} from '../../support/process/events/duplicate-window.ts';
import {
  oauthSelectionFixture,
} from '../../../../../libs/models/main/test/support/oauth-selection.ts';
import {
  AccessRole, ActorId, SharedEvent, MessageField, GrantResource, HttpMethod,
} from '../../conversations/examples.ts';
import { AccountReview, AccountCommand } from '../account-examples.ts';
import {
  ConnectionExample, checkPrivacy, refusalReply, commandReply, changeReply,
} from './profile-responses.ts';

const profileField = 'profile';
const installation = 'test';
const validationFailure = 'validation';
const automaticChoice = 'automatic';
const removeMember = 'remove';
const grantCase = 'grant';
const chatCase = 'chat';
const selectionSaved = 'connection.selected';
const changedInput = 'conflict';
const staleChoice = 'stale';

const config = testAuthConfig({ expectedOrgId: ConnectionExample.Organisation });
const privateCanary = 'private-custody-canary';
const material = 'synthetic-bearer-value';
let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let binding: Awaited<ReturnType<typeof createStore>>;
let counter = 0;
const logs: string[] = [];

/** Save log lines so the test can detect accidental disclosure of credentials. */
function write(line: string)
{
  logs.push(line);
}
const logDestination = { write };

/** Open the integration routes with the prepared identity and account services. */
function startApp(store = nats.store, silo = installation,
  loadOAuthConfiguration?: OAuthConfigurationLoader)
{

  /** Map only a known sign-in identity to a member in the test installation. */
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject);
  }
  const memberReads = { silo, store, binding,
    db: pgDb(storage.queue), feed: { memberId },
    ...(loadOAuthConfiguration ? { loadOAuthConfiguration } : {}) };
  return buildServer(config, { memberReads, logDestination });
}

/** Save the member and apply the same grant to the local authorisation service. */
async function join(memberId: string)
{
  const role = memberId === AccessRole.Admin ? AccessRole.Admin : AccessRole.Member;
  const data = { memberId, role, email: `${memberId}@example.test`, displayName: memberId };
  const event = envelope(installation, `member-${memberId}`, SharedEvent.MemberJoined, data);
  const expectedSequence = await nats.store.head(event.subject);
  await nats.store.append({ event, expectedSequence });
  const permissions = memberAuthorisation(binding);
  await permissions.handler.handle(event, pgDb(storage.queue));
}

/** Start a private store, authorisation service and Server for the account tests. */
async function initialise()
{
  nats = await shortDuplicateWindowFixture();
  fga = await openfga();
  storage = await databases();
  binding = await createStore(fga.apiUrl, installation);
  for (const member of [ActorId.Alice, ActorId.Bob, AccessRole.Admin]) {
    await join(member);
  }
  vi.stubEnv('LOG_LEVEL', 'info');
  app = startApp();
}
beforeAll(initialise, 120_000);

/** Release the application and the test services it used. */
async function close()
{
  await app?.close();
  await storage?.close();
  await fga?.close();
  await nats?.close();
  vi.unstubAllEnvs();
}
afterAll(close);

/** Create the signed member session sent to the integration route. */
function headers(memberId: string = ActorId.Alice, orgId: string = ConnectionExample.Organisation)
{
  const now = Math.floor(Date.now() / 1000);
  const session = { sub: memberId, orgId, roles: [AccessRole.Owner], authTime: now, exp: now + 60 };
  return { origin: new URL(config.redirectUri).origin,
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
}

/** Record a personal profile and the reviewed server it belongs to. */
async function saved()
{
  counter += 1;
  const serverId = `server${counter}`;
  const changeRef = `save${counter}`;
  const profileId = `profile${counter}`;
  const subject = `connection-alice-${serverId}-${profileId}`;
  const locator = 'https://example.test/mcp';
  const hash = createHash('sha256');
  hash.update(JSON.stringify(locator));
  const data = { userId: ActorId.Alice, serverId, profile: profileId,
    secretRef: `secret:${privateCanary}`, activation: {
      connectionId: 'installed', ownerKind: AccountReview.Personal, purpose: AccountReview.Personal,
        generation: 1,
      uid: privateCanary, resourceVersion: privateCanary, endpointDigest: hash.digest('hex'),
      operationId: `save${counter}`, changedBy: ActorId.Alice, expectedSequence: 0,
      appendUntil: Date.now() + 60_000, reason: ConnectionExample.CreateToken,
    } };
  const operationHash = createHash('sha256');
  operationHash.update(JSON.stringify([installation, subject, changeRef]));
  data.activation.operationId = operationHash.digest('hex');
  const event = envelope(installation, subject, 'connection.created', data, data.activation.operationId);
  event.source = 'opencrane-server';
  event.commandId = changeRef;
  event.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([event]);
  const revision = await nats.store.head(subject);
  const registered = envelope(installation, `mcp-${serverId}`, 'mcp.server_registered',
    { serverId, kind: AccountReview.Remote, locator, registeredBy: AccessRole.Admin });
  const now = Date.now();
  const catalogue = { serverId, connectionId: 'installed', accountMode: AccountReview.Personal,
    tools: [], toolCount: 0, schemaDigest: catalogueDigest([]),
    checkedAt: new Date(now).toISOString(), expiresAt: new Date(now + 300_000).toISOString() };
  const discovered = envelope(installation, registered.subject, 'mcp.server_discovered', catalogue);
  await nats.seed([registered, discovered]);
  const policyRevision = await nats.store.head(registered.subject);
  const reviewed = envelope(installation, registered.subject, 'mcp.server_reviewed', {
    serverId, connectionId: 'installed', accountMode: AccountReview.Personal, tools: [],
    catalogueDigest: catalogue.schemaDigest, policyRevision, reviewedBy: AccessRole.Admin,
  });
  reviewed.principal = { kind: MessageField.Human, id: AccessRole.Admin };
  const published = envelope(installation, registered.subject, 'mcp.server_published',
    { serverId, publishedBy: AccessRole.Admin });
  await nats.seed([reviewed, published]);
  const grant = envelope(installation, grantStream(GrantResource.ToolServer, serverId),
    SharedEvent.GrantGiven, {
    resourceType: GrantResource.ToolServer, resourceId: serverId, granteeKind: AccessRole.Member,
    granteeId: ActorId.Alice, grantedBy: AccessRole.Admin,
  });
  await nats.seed([grant]);
  const permissions = memberAuthorisation(binding);
  await permissions.handler.handle(grant, pgDb(storage.queue));
  const url = `/api/my/tools/${serverId}/selection`;
  return { serverId, profileId, subject, revision, url, changeRef };
}

/** Bind the requested choice to the saved profile revision. */
function selection(fixture: Awaited<ReturnType<typeof saved>>)
{
  return { action: AccountCommand.Select, connectionId: 'installed', changeRef: 'choice',
    expectedSequence: 0,
    profileId: fixture.profileId, profileRevision: fixture.revision };
}

/** Submit the change and check that no private credential reached the response or logs. */
async function post(url: string, payload: object | string, requestHeaders = headers())
{
  const response = await app.inject({ method: HttpMethod.Write, url, payload, headers: requestHeaders });
  checkPrivacy(response, logs, privateCanary);
  checkPrivacy(response, logs, material);
  return response;
}

/** Replay the same selection and clearance without additional writes. */
async function savesOnce()
{
  const fixture = await saved();
  const input = selection(fixture);
  const response = await post(fixture.url, input);
  assert.equal(response.statusCode, 200);
  const selected = commandReply(response);
  const selectedCheck = expect(selected);
  selectedCheck.toEqual({ status: ConnectionExample.Selected,
    sequence: await nats.store.head(`connection-selection-alice-${fixture.serverId}`),
    changeRef: 'choice' });
  const clear = { action: ConnectionExample.Clear, connectionId: 'installed',
    changeRef: ConnectionExample.Clear,
    expectedSequence: selected.sequence };
  const cleared = await post(fixture.url, clear);
  assert.equal(cleared.statusCode, 200);
  const jsonCheck = expect(commandReply(cleared));
  jsonCheck.toEqual({ status: ConnectionExample.Cleared,
    sequence: await nats.store.head(`connection-selection-alice-${fixture.serverId}`),
    changeRef: ConnectionExample.Clear });
  const position = await nats.store.head();
  const responseCheck = expect(commandReply((await post(fixture.url, input))));
  responseCheck.toEqual(selected);
  const repeatedClear = expect(commandReply((await post(fixture.url, clear))));
  repeatedClear.toEqual(commandReply(cleared));
  assert.equal(await nats.store.head(), position);
  const rows = await history(nats.store, `connection-selection-alice-${fixture.serverId}`, installation);
  assert.equal(rows.length, 2);
  const stringifyCheck = expect(JSON.stringify(rows));
  stringifyCheck.not.toContain(privateCanary);
}
it('saves an explicit select and clear once and returns their original receipts', savesOnce);

/** Select an OAuth profile and recover its saved change after a restart. */
async function selectsOAuth()
{
  const fixture = await saved();
  const oauth = await oauthSelectionFixture(nats, ActorId.Alice, fixture.serverId);
  const { serverId: _serverId, ...input } = oauth.command;
  assert.equal((await post(fixture.url, input)).statusCode, 409);
  await app.close();
  app = startApp(nats.store, installation, oauth.loadConfiguration);
  try {
    assert.equal((await post(fixture.url, input)).statusCode, 200);
    const recovered = await app.inject({ url: `${fixture.url}/changes/choice`, headers: headers() });
    const jsonCheck = expect(changeReply(recovered));
    jsonCheck.toMatchObject({ action: AccountCommand.Select, profileId: 'oauth',
      profileRevision: oauth.revision });
    const bodyCheck = expect(recovered.body);
    bodyCheck.not.toContain('synthetic');
    assert.equal((await post(fixture.url, input, headers(ActorId.Bob))).statusCode, 403);
  } finally {
    await app.close();
    app = startApp();
  }
}
it('selects verified OAuth through trusted configuration and recovers a safe receipt', selectsOAuth);

/** Refuse an invalid selection without saving a change. */
async function rejectsInput(patch: object)
{
  const fixture = await saved();
  const position = await nats.store.head();
  const response = await post(fixture.url, { ...selection(fixture), ...patch });
  assert.equal(response.statusCode, 400);
  const jsonCheck = expect(refusalReply(response));
  jsonCheck.toEqual({ status: ConnectionExample.Refused });
  assert.equal(await nats.store.head(), position);
}
it.each([{ extra: privateCanary }, { label: material }, { userId: ActorId.Alice },
  { ownerId: ActorId.Alice }, { ownerKind: validationFailure },
  { silo: installation }, { serverId: 'other' }, { action: automaticChoice },
    { action: ConnectionExample.Clear },
  { profileId: '' }, { changeRef: 'bad ref' }, { connectionId: 'x'.repeat(201) },
  { expectedSequence: -1 }, { expectedSequence: 0.5 }, { profileRevision: 0 }])(
  'refuses invalid or overridden fields %j without saving', rejectsInput);

/** Check that the request stays inside the signed-in member’s authority. */
async function boundary()
{
  const fixture = await saved();
  const input = selection(fixture);
  const position = await nats.store.head();
  const anonymous = { origin: headers().origin, cookie: '' };
  assert.equal((await post(fixture.url, input, anonymous)).statusCode, 401);
  assert.equal((await post(fixture.url, input, headers(ActorId.Alice,
    ConnectionExample.OtherSilo))).statusCode, 403);
  for (const origin of ['', 'https://foreign.test', `${headers().origin}/`]) {
    assert.equal((await post(fixture.url, input, { ...headers(), origin })).statusCode, 403);
  }
  for (const member of [ActorId.Bob, AccessRole.Admin]) {
    assert.equal((await post(fixture.url, input, headers(member))).statusCode, 403);
    const forged = { ...input, userId: ActorId.Alice };
    assert.equal((await post(fixture.url, forged, headers(member))).statusCode, 400);
  }
  assert.equal((await post(`${fixture.url}?changeRef=other`, input)).statusCode, 400);
  assert.equal((await post(fixture.url.replace(fixture.serverId, 'bad%20id'), input)).statusCode, 400);
  const jsonHeaders = { ...headers(), 'content-type': 'application/json' };
  for (const body of ['{', 'null', '[]']) {
    assert.equal((await post(fixture.url, body, jsonHeaders)).statusCode, 400);
  }
  assert.equal((await post(fixture.url, 'x'.repeat(24 * 1024 + 1), jsonHeaders)).statusCode, 413);
  await app.close();
  app = startApp(nats.store, ConnectionExample.OtherSilo);
  assert.equal((await post(fixture.url, input)).statusCode, 403);
  await app.close();
  app = startApp();
  assert.equal(await nats.store.head(), position);
}
it('requires the own session, silo and exact Origin and bounded JSON without query fields', boundary);

/** Reject a saved choice that no longer matches the profile revision. */
async function stale(patch: object)
{
  const fixture = await saved();
  const position = await nats.store.head();
  const response = await post(fixture.url, { ...selection(fixture), ...patch });
  assert.equal(response.statusCode, 409);
  const jsonCheck = expect(refusalReply(response));
  jsonCheck.toEqual({ status: ConnectionExample.Refused });
  assert.equal(await nats.store.head(), position);
}
it.each([{ expectedSequence: 1 }, { profileRevision: 1 }, { profileId: ConnectionExample.Missing },
  { connectionId: 'other' }])('refuses stale selection facts %j', stale);

/** Recover the original saved receipt after a restart and a lost reply. */
async function recover(lost: boolean)
{
  const fixture = await saved();
  const input = selection(fixture);
  const append = nats.store.append.bind(nats.store);

  /** Save the change before simulating a lost acknowledgement. */
  async function loseReply(command: Parameters<typeof append>[0]): Promise<never>
  {
    await append(command);
    throw new Error(privateCanary);
  }
  if (lost) {
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementationOnce(loseReply);
  }
  const first = await post(fixture.url, input);
  assert.equal(first.statusCode, lost ? 503 : 200);
  vi.restoreAllMocks();
  const url = `${fixture.url}/changes/choice`;
  const recovered = await app.inject({ url, headers: headers() });
  assert.equal(recovered.statusCode, 200);
  const original = changeReply(recovered);
  const originalCheck = expect(original);
  originalCheck.toMatchObject({ status: ConnectionExample.Confirmed, action: AccountCommand.Select,
    changeRef: 'choice',
    profileId: fixture.profileId, profileRevision: fixture.revision });
  const clear = { action: ConnectionExample.Clear, connectionId: 'installed',
    changeRef: ConnectionExample.Clear,
    expectedSequence: original.sequence };
  const cleared = await post(fixture.url, clear);
  assert.equal(cleared.statusCode, 200);
  await waitForDuplicateWindow(nats);
  const position = await nats.store.head();
  const noAppend = vi.spyOn(nats.store, 'append');
  try {
    const retry = await post(fixture.url, input);
    const jsonCheck = expect(commandReply(retry));
    jsonCheck.toEqual({ status: ConnectionExample.Selected, sequence: original.sequence,
      changeRef: 'choice' });
    const responseCheck = expect(commandReply((await post(fixture.url, clear))));
    responseCheck.toEqual(commandReply(cleared));
    assert.equal((await post(fixture.url, { ...input, profileId: 'other' })).statusCode, 409);
    assert.equal((await post(fixture.url, { ...clear, changeRef: 'choice' })).statusCode, 409);
    assert.equal((await post(fixture.url, { ...input, changeRef: 'new' })).statusCode, 409);
    const noAppendCheck = expect(noAppend);
    noAppendCheck.not.toHaveBeenCalled();
    assert.equal(await nats.store.head(), position);
    const missing = await app.inject({ url: `${fixture.url}/changes/missing`, headers: headers() });
    assert.equal(missing.statusCode, 404);
    const missingReceipt = expect(refusalReply(missing));
    missingReceipt.toEqual({ status: ConnectionExample.Unconfirmed });
  } finally {
    vi.restoreAllMocks();
  }
}
it.each([false, true])('recovers the original after later changes and expiry (lost reply: %s)', recover);

/** Handle an uncertain append without publishing a second choice. */
async function unknownAppend()
{
  const fixture = await saved();
  const position = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  append.mockResolvedValueOnce({ status: ConnectionExample.Unavailable, cause: new Error(privateCanary) });
  try {
    const response = await post(fixture.url, selection(fixture));
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Unavailable });
    assert.equal(append.mock.calls.length, 1);
    assert.equal(await nats.store.head(), position);
    const url = `${fixture.url}/changes/choice`;
    const missing = await app.inject({ url, headers: headers() });
    const missingReceipt = expect(refusalReply(missing));
    missingReceipt.toEqual({ status: ConnectionExample.Unconfirmed });
  } finally {
    vi.restoreAllMocks();
  }
}
it('keeps an unconfirmed append unavailable without automatically resending', unknownAppend);

/** Reject a selection based on a profile the member can no longer use. */
async function unavailableProfile(kind: string)
{
  const fixture = await saved();
  if (kind === ConnectionExample.Revoke || kind === ConnectionExample.Disable) {
    const expectedSequence = kind === ConnectionExample.Disable ? 0 : fixture.revision;
    const actor = kind === ConnectionExample.Disable ? AccessRole.Admin : ActorId.Alice;
    const input = { action: kind, userId: ActorId.Alice, serverId: fixture.serverId,
      profileId: fixture.profileId, changeRef: kind, expectedSequence };
    await changePersonalConnection(nats.store, binding, actor, input);
  }
  const rows = await history(nats.store, fixture.subject, installation);
  const row = rows[0]!;
  const profile = connectionCreatedDataSchema.parse(row.event.data);
  if (kind === ConnectionExample.OtherSilo) {
    profile.userId = ActorId.Bob;
    profile.activation!.changedBy = ActorId.Bob;
    row.event.subject = `connection-bob-${fixture.serverId}-${fixture.profileId}`;
    row.event.principal = { kind: MessageField.Human, id: ActorId.Bob };
    row.event.data = profile;
    assert.equal(foldConnection(rows).status, ConnectionExample.Unverified);
  } else if (kind === ConnectionExample.Company || kind === validationFailure) {
    row.event.data = { ...profile, activation: { ...profile.activation, ownerKind: kind } };
  }
  const read = nats.store.readStream.bind(nats.store);

  /** Substitute the selected saved record while preserving the rest of the stream. */
  async function* replace(subject: string, from?: number, deadline?: number)
  {
    if (subject === fixture.subject) {
      yield* rows;
      return;
    }
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(replace);
  const position = await nats.store.head();
  try {
    assert.equal((await post(fixture.url, selection(fixture))).statusCode, 409);
    assert.equal(await nats.store.head(), position);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each([ConnectionExample.OtherSilo, ConnectionExample.Company, validationFailure,
  ConnectionExample.Revoke, ConnectionExample.Disable])(
  'refuses a %s profile without saving or choosing another account', unavailableProfile);

/** Change the member’s access just before the selection is saved. */
async function accessRace(kind: string)
{
  const fixture = await saved();
  const read = nats.store.readStream.bind(nats.store);
  const append = nats.store.append.bind(nats.store);
  let delayed = false;
  let removal: ReturnType<typeof envelope> | undefined;

  /** Control when the route sees an intervening event or failed read. */
  async function* load(subject: string, from?: number, deadline?: number)
  {
    assert.doesNotMatch(subject, /^conversation-/u);
    if (!delayed && subject === fixture.subject) {
      delayed = true;
      assert.ok(deadline! - performance.now() > 2_000);
      await delay(2_100);
      await nats.seed([envelope(installation, 'conversation-busy', 'conversation.closed',
        { conversationId: 'busy', closedBy: ActorId.Alice })]);
    }
    yield* read(subject, from, deadline);
  }

  /** Apply the competing change at the conditional write. */
  async function race(command: Parameters<typeof append>[0])
  {
    assert.ok(command.deadline! - performance.now() <= 2_000);
    if (kind === removeMember) {
      removal = envelope(installation, ConnectionExample.MemberStream, ConnectionExample.MemberRemoved,
        { memberId: ActorId.Alice, removedBy: AccessRole.Admin });
      await nats.seed([removal]);
    } else if (kind === grantCase) {
      const event = envelope(installation, grantStream(GrantResource.ToolServer, fixture.serverId),
        'grant.revoked', {
        resourceType: GrantResource.ToolServer, resourceId: fixture.serverId, granteeKind: AccessRole.Member,
        granteeId: ActorId.Alice, revokedBy: AccessRole.Admin,
      });
      await nats.seed([event]);
    } else {
      await nats.seed([envelope(installation, 'conversation-busy', 'conversation.closed',
        { conversationId: 'busy', closedBy: ActorId.Alice })]);
    }
    return append(command);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(load);
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(race);
  try {
    const response = await post(fixture.url, selection(fixture));
    assert.equal(response.statusCode, kind === chatCase ? 200 : 503);
    const subject = `connection-selection-alice-${fixture.serverId}`;
    const rows = await history(nats.store, subject, installation);
    assert.equal(rows.length, kind === chatCase ? 1 : 0);
  } finally {
    vi.restoreAllMocks();
    if (removal) {
      const permissions = memberAuthorisation(binding);
      await permissions.handler.handle(removal, pgDb(storage.queue));
      await join(ActorId.Alice);
    }
  }
}
it.each([removeMember, grantCase, chatCase])(
  'loads slow history before the short access check and handles a %s race', accessRace);

/** Keep a repeated clearance from removing a later selection. */
async function clearReplacement()
{
  const fixture = await saved();
  const selected = await post(fixture.url, selection(fixture));
  assert.equal(selected.statusCode, 200);
  const event = envelope(installation, `mcp-${fixture.serverId}`, 'mcp.server_registered', {
    serverId: fixture.serverId, kind: AccountReview.Remote, locator: 'https://replacement.test/mcp',
    registeredBy: AccessRole.Admin,
  });
  await nats.seed([event]);
  const input = { action: ConnectionExample.Clear, connectionId: 'installed',
    changeRef: ConnectionExample.Clear,
    expectedSequence: commandReply(selected).sequence };
  assert.equal((await post(fixture.url, input)).statusCode, 200);
}
it('can still clear the saved choice after installation replacement', clearReplacement);

/** Save a choice without a credential lookup, provider call or Computer wake. */
async function noExternalEffects()
{
  const fixture = await saved();
  const append = vi.spyOn(nats.store, 'append');
  const provider = vi.spyOn(globalThis, 'fetch');
  const credentials = vi.spyOn(custody, 'connectionCustody');
  const wake = vi.spyOn(models, 'mcpInstanceCommand');
  try {
    assert.equal((await post(fixture.url, selection(fixture))).statusCode, 200);
    assert.equal(append.mock.calls.length, 1);
    const eventCheck = expect(append.mock.calls[0]![0].event);
    eventCheck.toMatchObject({ type: selectionSaved });
    const providerCheck = expect(provider);
    providerCheck.not.toHaveBeenCalled();
    const credentialsCheck = expect(credentials);
    credentialsCheck.not.toHaveBeenCalled();
    const wakeCheck = expect(wake);
    wakeCheck.not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
}
it('saves only the choice, with no custody, provider, credential release or wake calls', noExternalEffects);

/** Grant a different member tool access without sharing this profile. */
async function anotherMemberWithToolAccess(member: string)
{
  const fixture = await saved();
  const grant = envelope(installation, grantStream(GrantResource.ToolServer, fixture.serverId),
    SharedEvent.GrantGiven, {
    resourceType: GrantResource.ToolServer, resourceId: fixture.serverId, granteeKind: AccessRole.Member,
    granteeId: member, grantedBy: AccessRole.Admin,
  });
  await nats.seed([grant]);
  const permissions = memberAuthorisation(binding);
  await permissions.handler.handle(grant, pgDb(storage.queue));
  const position = await nats.store.head();
  assert.equal((await post(fixture.url, selection(fixture), headers(member))).statusCode, 409);
  assert.equal(await nats.store.head(), position);
}
it.each([ActorId.Bob, AccessRole.Admin])('tool access does not let %s select Alice’s profile',
  anotherMemberWithToolAccess);

/** Hide an account history failure after the requester loses access. */
async function historyFailureAfterRemoval(kind: string, removed: boolean)
{
  const fixture = await saved();
  const input = selection(fixture);
  const requestHeaders = headers();
  assert.equal((await post(fixture.url, input, requestHeaders)).statusCode, 200);
  const removal = envelope(installation, ConnectionExample.MemberStream, ConnectionExample.MemberRemoved,
    { memberId: ActorId.Alice, removedBy: AccessRole.Admin });
  if (removed) {
    // Keep the session and access projection unchanged while recording the removal.
    await nats.seed([removal]);
  }
  const position = await nats.store.head();
  const selectionSubject = `connection-selection-alice-${fixture.serverId}`;
  const failedSubjects: Record<string, string> = {
    selection: selectionSubject,
    server: `mcp-${fixture.serverId}`,
    profile: fixture.subject,
  };
  const subjects: string[] = [];
  const read = nats.store.readStream.bind(nats.store);

  /** Fail the selected history read while recording which streams were checked. */
  async function* failHistory(subject: string, from?: number, deadline?: number)
  {
    subjects.push(subject);
    if (subject === failedSubjects[kind]) {
      throw new Error(privateCanary);
    }
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(failHistory);
  try {
    let retry = input;
    let expectedStatus = 503;
    let expectedBody: { status: string } = { status: ConnectionExample.Unavailable };
    if (kind === changedInput) {
      retry = { ...input, profileId: 'other' };
      expectedStatus = 409;
      expectedBody = { status: ConnectionExample.Refused };
    }
    if (removed) {
      expectedStatus = 403;
      expectedBody = { status: ConnectionExample.Refused };
    }
    const response = await post(fixture.url, retry, requestHeaders);
    assert.equal(response.statusCode, expectedStatus);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual(expectedBody);
    assert.equal(await nats.store.head(), position);

    /** Select only membership lookups from the observed subjects. */
    function isMembership(subject: string)
    {
      return subject === ConnectionExample.MemberStream;
    }
    const membershipReads = subjects.filter(isMembership);
    const membershipReadsCheck = expect(membershipReads);
    membershipReadsCheck.toEqual([ConnectionExample.MemberStream]);
    assert.equal(subjects[0], selectionSubject);
  } finally {
    vi.restoreAllMocks();
    if (removed) {
      const permissions = memberAuthorisation(binding);
      await permissions.handler.handle(removal, pgDb(storage.queue));
      await join(ActorId.Alice);
    }
  }
}
it.each([
  [changedInput, true], ['selection', true], ['server', true], [profileField, true],
  [changedInput, false], ['selection', false], ['server', false], [profileField, false],
])('checks current access before exposing %s history errors (removed: %s)',
  historyFailureAfterRemoval);

/** Keep control of the list of approved assistants with the profile owner. */
async function ownerOnlyAssistantList()
{
  const fixture = await saved();
  const input = { ...selection(fixture), allowedAssistantIds: [] };
  const first = await post(fixture.url, input);
  assert.equal(first.statusCode, 200);
  const sequence = commandReply(first).sequence;
  const changed = { ...input, expectedSequence: sequence, changeRef: 'allow-own',
    allowedAssistantIds: ['own-assistant'] };
  const before = await nats.store.head();
  assert.equal((await post(fixture.url, changed, headers(AccessRole.Admin))).statusCode, 403);
  assert.equal((await post(fixture.url, { ...changed, userId: ActorId.Alice },
    headers(AccessRole.Admin))).statusCode, 400);
  assert.equal(await nats.store.head(), before);
  const result = await post(fixture.url, changed);
  assert.equal(result.statusCode, 200);
  assert.ok(commandReply(result).sequence > sequence);
  const rows = await history(nats.store, `connection-selection-alice-${fixture.serverId}`, installation);
  assert.equal(rows.length, 2);
  const dataCheck = expect(rows[0]?.event.data);
  dataCheck.toMatchObject({ allowedAssistantIds: [] });
  const updatedAssistants = expect(rows[1]?.event.data);
  updatedAssistants.toMatchObject({ allowedAssistantIds: ['own-assistant'] });
  assert.equal((await post(fixture.url, { ...changed, changeRef: staleChoice })).statusCode, 409);
}
it('only the signed-in owner can save the assistant list with one conditional append',
  ownerOnlyAssistantList);

/** Make one distinct assistant identifier at the allowed length. */
function maximumAssistantId(index: number)
{
  return `assistant-${index}`.padEnd(200, 'a');
}

/** Exercise the largest valid assistant list through the HTTP route. */
async function maximumAssistantList()
{
  const fixture = await saved();
  const allowedAssistantIds: string[] = [];
  for (let index = 0; index < 100; index++) {
    allowedAssistantIds.push(maximumAssistantId(index));
  }
  const input = { ...selection(fixture), allowedAssistantIds };
  assert.ok(Buffer.byteLength(JSON.stringify(input)) > 4096);
  const response = await post(fixture.url, input);
  assert.equal(response.statusCode, 200);
  const rows = await history(nats.store, `connection-selection-alice-${fixture.serverId}`, installation);
  assert.equal(rows.length, 1);
  const dataCheck = expect(rows[0]?.event.data);
  dataCheck.toMatchObject({ allowedAssistantIds });
}
it('accepts the advertised maximum assistant list through the bounded HTTP route',
  maximumAssistantList);
