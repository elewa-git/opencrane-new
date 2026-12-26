/** @file Check who can inspect profile metadata as an administrator without reading a credential. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { OpenFgaClient } from '@openfga/sdk';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import * as custody from '@opencrane/secrets/connection-custody';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { catalogueDigest } from '@opencrane/events/mcp-catalogue';
import { envelope } from '@opencrane/event-store/model-event';
import { pgDb } from '@opencrane/projections/postgres';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { buildServer } from '../src/server.ts';
import { AccessRole, ActorId, SharedEvent, MessageField } from './conversations/examples.ts';
import { AccountReview } from './connections/account-examples.ts';
import {
  ConnectionExample, checkPrivacy, refusalReply, adminReply,
} from './connections/access/profile-responses.ts';

const demotedMember = 'demoted';
const accessDenied = 'denied';
const controlFailure = 'control failed';
const serverFailure = 'server failed';
const userField = 'userId';
const serverField = 'serverId';
const profileField = 'profile';
const subjectField = 'subject';
const legacyProfile = 'legacy';
const failedRequest = 'failed';
const rotationCase = 'rotation';
const invalidRecord = 'invalid';
const installation = 'test';
const validationFailure = 'validation';
const successfulRequest = 'success';
const uidField = 'uid';

const config = testAuthConfig({ expectedOrgId: ConnectionExample.Organisation });
const privateCanary = 'private-custody-canary';
let nats: Awaited<ReturnType<typeof natsFixture>>;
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
afterEach(vi.restoreAllMocks);

/** Save the member and apply the same grant to the local authorisation service. */
async function join(memberId: string)
{
  let role: string = AccessRole.Member;
  if (memberId === AccessRole.Admin || memberId === AccessRole.Owner) {
    role = memberId;
  }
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
  nats = await natsFixture();
  fga = await openfga();
  storage = await databases();
  binding = await createStore(fga.apiUrl, installation);
  for (const member of [ActorId.Alice, ActorId.Bob, AccessRole.Admin, AccessRole.Owner]) {
    await join(member);
  }
  vi.stubEnv('LOG_LEVEL', 'info');
  app = startApp();
}

/** Open the integration routes with the prepared identity and account services. */
function startApp()
{

  /** Map only a known sign-in identity to a member in the test installation. */
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject === ConnectionExample.Unmapped ? undefined : subject);
  }
  const memberReads = { silo: installation, store: nats.store, binding,
    db: pgDb(storage.queue), feed: { memberId } };
  return buildServer(config, { memberReads, logDestination: { write } });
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
function headers(memberId: string = AccessRole.Admin, orgId: string = ConnectionExample.Organisation)
{
  const now = Math.floor(Date.now() / 1000);
  const session = { sub: memberId, orgId, roles: [AccessRole.Owner], authTime: now, exp: now + 60 };
  return { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
}

/** Record a personal profile and the reviewed server it belongs to. */
async function saved(serverId = `server${counter + 1}`)
{
  counter += 1;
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
  const event = envelope(installation, subject, 'connection.created', data, data.activation.operationId);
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
  const url = `/api/integrations/${serverId}/members/alice/profiles/${profileId}`;
  return { serverId, profileId, subject, event, data, revision, url };
}

/** Select only calls that check the administrator’s current permission. */
function isPermissionCheck(call: Parameters<OpenFgaClient['check']>)
{
  return call[0].relation === AccessRole.Admin;
}

/** Verify that the read needs no secret, provider call or account write. */
async function readsSafeMetadata(actor: string)
{
  const fixture = await saved();
  const append = vi.spyOn(nats.store, 'append');
  const head = vi.spyOn(nats.store, 'head');
  const noCustody = vi.spyOn(custody, 'connectionCustody');
  const provider = vi.spyOn(globalThis, 'fetch');
  const check = vi.spyOn(OpenFgaClient.prototype, 'check');
  const response = await app.inject({ url: fixture.url, headers: headers(actor) });
  assert.equal(response.statusCode, 200);
  const jsonCheck = expect(adminReply(response));
  jsonCheck.toEqual({ serverId: fixture.serverId, profileId: fixture.profileId,
    profileRevision: fixture.revision, controlRevision: 0, status: ConnectionExample.Unverified,
    generation: 1, adminBlocked: false, serverAvailable: true, callsAvailable: false });
  checkPrivacy(response, logs, privateCanary);
  const permissions = check.mock.calls.filter(isPermissionCheck);
  assert.equal(permissions.length, 1);
  assert.equal(check.mock.calls[0]?.[0].relation, AccessRole.Admin);
  const headCheck = expect(head);
  headCheck.not.toHaveBeenCalled();
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  const noCustodyCheck = expect(noCustody);
  noCustodyCheck.not.toHaveBeenCalled();
  for (const [request] of provider.mock.calls) {
    let address: string;
    if (request instanceof Request) {
      address = request.url;
    } else {
      address = String(request);
    }
    assert.equal(address.startsWith(fga.apiUrl), true);
  }
}
it.each([AccessRole.Admin, AccessRole.Owner])('lets current %s inspect safe metadata without effects',
  readsSafeMetadata);

/** Keep the profile private when the session cannot administer this silo. */
async function refusesSessions()
{
  const fixture = await saved();
  for (const actor of [ActorId.Alice, ActorId.Bob, ConnectionExample.Unmapped]) {
    for (const url of [fixture.url, `${fixture.url}-missing`]) {
      const response = await app.inject({ url, headers: headers(actor) });
      assert.equal(response.statusCode, 403);
      const jsonCheck = expect(refusalReply(response));
      jsonCheck.toEqual({ status: ConnectionExample.Refused });
      checkPrivacy(response, logs, privateCanary);
    }
  }
  const foreign = await app.inject({ url: fixture.url, headers: headers(AccessRole.Admin,
    ConnectionExample.OtherSilo) });
  assert.equal(foreign.statusCode, 403);
  checkPrivacy(foreign, logs, privateCanary);
  const anonymous = await app.inject({ url: fixture.url });
  assert.equal(anonymous.statusCode, 401);
  checkPrivacy(anonymous, logs, privateCanary);
}
it('ignores cookie roles and refuses members, unmapped and foreign sessions', refusesSessions);

/** Reject identity overrides and unexpected body framing on a read. */
async function rejectsOverrides()
{
  const fixture = await saved();
  for (const key of [userField, 'ownerId', 'siloId', 'profileId', serverField]) {
    const response = await app.inject({ url: `${fixture.url}?${key}=other`, headers: headers() });
    assert.equal(response.statusCode, 400);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Refused });
    checkPrivacy(response, logs, privateCanary);
  }
  for (const framing of [{ 'content-length': '1' }, { 'transfer-encoding': 'chunked' }]) {
    const response = await app.inject({ url: fixture.url, headers: { ...headers(), ...framing } });
    assert.equal(response.statusCode, 400);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Refused });
    checkPrivacy(response, logs, privateCanary);
  }
}
it('rejects identity overrides and both forms of GET body framing', rejectsOverrides);

/** Recheck authority after a slow or failed account lookup. */
async function orderedAccess(outcome: string)
{
  const fixture = await saved();
  const read = nats.store.readStream.bind(nats.store);
  const client = new OpenFgaClient(binding);
  const check = client.check.bind(client);
  const subjects: string[] = [];
  const deadlines: number[] = [];
  let permissionChecks = 0;
  let changed: ReturnType<typeof envelope> | undefined;

  /** Observe or interrupt the authority check for this request. */
  async function permission(...args: Parameters<typeof check>)
  {
    if (args[0].relation === AccessRole.Admin) {
      permissionChecks += 1;
      const subjectsCheck = expect(subjects);
      subjectsCheck.toContain(fixture.subject);
      if (permissionChecks > 1) {
        throw new Error(privateCanary);
      }
      if (outcome === accessDenied) {
        return { ...await check(...args), allowed: false };
      }
    }
    return check(...args);
  }

  /** Apply an intervening access change while loading the requested profile. */
  async function* prepare(subject: string, from?: number, deadline?: number)
  {
    subjects.push(subject);
    if (!subject.startsWith('member-') && subject !== ConnectionExample.OwnershipStream) {
      deadlines.push(deadline!);
      assert.ok(deadline! - performance.now() <= 10_000);
      assert.ok(deadline! - performance.now() > 0);
    }
    if (subject === fixture.subject) {
      if (outcome.startsWith(demotedMember) || outcome === ConnectionExample.Removed) {
        let data: EventPayload = { memberId: AccessRole.Admin, previousRole: AccessRole.Admin,
          newRole: AccessRole.Member, changedBy: AccessRole.Owner };
        let type: string = SharedEvent.MemberRoleChanged;
        if (outcome === ConnectionExample.Removed) {
          type = ConnectionExample.MemberRemoved;
          data = { memberId: AccessRole.Admin, removedBy: AccessRole.Owner };
        }
        changed = envelope(installation, ConnectionExample.AdminStream, type, data);
        await nats.seed([changed]);
      }
      if (outcome === ConnectionExample.SlowRead) {
        await delay(2_100);
        const chat = envelope(installation, 'conversation-busy', 'conversation.closed',
          { conversationId: 'busy', closedBy: ActorId.Alice });
        await nats.seed([chat]);
      }
      if (outcome.endsWith(ConnectionExample.Missing)) {
        return;
      }
    }
    if ((subject === fixture.subject && outcome.endsWith(failedRequest)) ||
        (subject.startsWith('connection-control-') && outcome === controlFailure) ||
        (subject.startsWith('mcp-') && outcome === serverFailure)) {
      throw new Error(privateCanary);
    }
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(prepare);
  const checkSpy = vi.spyOn(OpenFgaClient.prototype, 'check');
  checkSpy.mockImplementation(permission);
  const head = vi.spyOn(nats.store, 'head');
  try {
    const response = await app.inject({ url: fixture.url, headers: headers() });
    let code = 200;
    let status: string = ConnectionExample.Unverified;
    if (outcome.startsWith(demotedMember) || outcome === ConnectionExample.Removed || outcome === accessDenied) {
      code = 403;
      status = ConnectionExample.Refused;
    } else if (outcome.endsWith(failedRequest)) {
      code = 503;
      status = ConnectionExample.Unavailable;
    } else if (outcome === ConnectionExample.Missing) {
      code = 404;
      status = ConnectionExample.Unconfirmed;
    }
    assert.equal(response.statusCode, code);
    if (code !== 200) {
      const jsonCheck = expect(refusalReply(response));
      jsonCheck.toEqual({ status });
    }
    checkPrivacy(response, logs, privateCanary);
    const filterCheck = expect(subjects.filter(isAdminHistory));
    filterCheck.toEqual([ConnectionExample.AdminStream]);
    const sliceCheck = expect(subjects.slice(-2));
    sliceCheck.toEqual([ConnectionExample.AdminStream, ConnectionExample.OwnershipStream]);
    assert.equal(subjects[0], fixture.subject);
    const subjectsCheck = expect(subjects);
    subjectsCheck.not.toContain('conversation-busy');
    assert.equal(new Set(deadlines).size, 1);
    const headCheck = expect(head);
    headCheck.not.toHaveBeenCalled();
    let expectedChecks = 1;
    if (outcome.startsWith(demotedMember) || outcome === ConnectionExample.Removed) {
      expectedChecks = 0;
    }
    assert.equal(permissionChecks, expectedChecks);
  } finally {
    vi.restoreAllMocks();
    if (changed) {
      const permissions = memberAuthorisation(binding);
      await permissions.handler.handle(changed, pgDb(storage.queue));
    }
    await join(AccessRole.Admin);
  }
}

/** Identify the membership records used to authorise this administrator. */
function isAdminHistory(subject: string)
{
  return subject === ConnectionExample.AdminStream;
}
it.each([successfulRequest, ConnectionExample.Missing, failedRequest, controlFailure, serverFailure,
  accessDenied,
  demotedMember, 'demoted failed', 'demoted missing', ConnectionExample.Removed,
    ConnectionExample.SlowRead])(
  'checks current access once after %s history without a write check', orderedAccess);

/** Refuse to use profile data that belongs to another account or installation. */
async function rejectsInvalidHistory(kind: string)
{
  const fixture = await saved();
  const read = nats.store.readStream.bind(nats.store);

  /** Present a changed saved record while retaining unrelated history. */
  async function* corrupt(subject: string, from?: number, deadline?: number)
  {
    for await (const row of read(subject, from, deadline)) {
      if (subject !== fixture.subject) {
        yield row;
        continue;
      }
      const event = structuredClone(row.event);
      const data: Record<string, EventPayload[string]> = { ...fixture.data };
      const activation: Record<string, EventPayload[string]> = { ...fixture.data.activation };
      data['activation'] = activation;
      if ([userField, serverField, profileField].includes(kind)) {
        data[kind] = ConnectionExample.OtherSilo;
      } else if (kind === ConnectionExample.SiloField) {
        event.silo = ConnectionExample.OtherSilo;
      } else if (kind === subjectField) {
        event.subject = 'connection-foreign';
      } else if (kind === legacyProfile) {
        delete data['activation'];
      } else if (kind === ConnectionExample.Company || kind === validationFailure) {
        activation['ownerKind'] = kind;
        activation['purpose'] = kind;
      } else if (kind === uidField) {
        activation[kind] = '';
      } else {
        activation[kind] = invalidRecord;
      }
      event.data = data;
      yield { ...row, event };
    }
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(corrupt);
  const response = await app.inject({ url: fixture.url, headers: headers() });
  if (kind === ConnectionExample.SiloField) {
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Unavailable });
  } else {
    assert.equal(response.statusCode, 404);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  }
  checkPrivacy(response, logs, privateCanary);
}
it.each([userField, serverField, profileField, ConnectionExample.SiloField, subjectField,
  legacyProfile, ConnectionExample.Company, validationFailure,
  uidField, 'generation', 'operationId', 'changedBy', 'expectedSequence'])(
  'reveals no bindings for a target with invalid %s', rejectsInvalidHistory);

/** Read the current profile after a credential rotation, withdrawal or block. */
async function lifecycle(action: string)
{
  const fixture = await saved();
  let generation: number | null = 1;
  let status: string = ConnectionExample.Unverified;
  let serverAvailable = true;
  let controlRevision = 0;
  let event: ReturnType<typeof envelope>;
  if (action === rotationCase) {
    const activation = { ...fixture.data.activation, generation: 2,
      operationId: `rotate${counter}`, reason: ConnectionExample.RotateToken,
        expectedSequence: fixture.revision };
    event = envelope(installation, fixture.subject, 'connection.refreshed',
      { ...fixture.data, activation }, activation.operationId);
    event.principal = { kind: MessageField.Human, id: ActorId.Alice };
    generation = 2;
  } else if (action === ConnectionExample.Revoke) {
    event = envelope(installation, fixture.subject, 'connection.revoked', {
      userId: ActorId.Alice, serverId: fixture.serverId, profile: fixture.profileId,
      revokedBy: ActorId.Alice, reason: ConnectionExample.OwnerRequested, expectedSequence: fixture.revision,
    });
    generation = null;
    status = ConnectionExample.Unavailable;
    serverAvailable = false;
  } else {
    event = envelope(installation, `connection-control-alice-${fixture.serverId}`,
      ConnectionExample.BlockedAccount, {
      userId: ActorId.Alice, serverId: fixture.serverId, profile: fixture.profileId,
      disabledBy: AccessRole.Admin, reason: ConnectionExample.BlockedByAdmin, expectedSequence: 0,
    });
  }
  await nats.seed([event]);
  const profileRevision = await nats.store.head(fixture.subject);
  if (action === ConnectionExample.Disable) {
    controlRevision = await nats.store.head(event.subject);
    const reconnect = await saved(fixture.serverId);
    const blocked = await app.inject({ url: reconnect.url, headers: headers() });
    const jsonCheck = expect(adminReply(blocked));
    jsonCheck.toMatchObject({ adminBlocked: true, controlRevision,
      callsAvailable: false });
  }
  const append = vi.spyOn(nats.store, 'append');
  const noCustody = vi.spyOn(custody, 'connectionCustody');
  for (let repeat = 0; repeat < 2; repeat += 1) {
    await app.close();
    app = startApp();
    const response = await app.inject({ url: fixture.url, headers: headers() });
    assert.equal(response.statusCode, 200);
    const jsonCheck = expect(adminReply(response));
    jsonCheck.toEqual({ serverId: fixture.serverId, profileId: fixture.profileId,
      profileRevision, controlRevision, status, generation, serverAvailable,
      adminBlocked: action === ConnectionExample.Disable, callsAvailable: false });
    checkPrivacy(response, logs, privateCanary);
  }
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  const noCustodyCheck = expect(noCustody);
  noCustodyCheck.not.toHaveBeenCalled();
}
it.each([rotationCase, ConnectionExample.Revoke, ConnectionExample.Disable])(
  'replays %s with exact profile and control revisions and no effects', lifecycle);
