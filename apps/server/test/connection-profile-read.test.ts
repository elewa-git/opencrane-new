/** @file Keep member profile details private and recheck membership after reading history. */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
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
import {
  AccessRole, ActorId, SharedEvent, MessageField, HttpMethod,
} from './conversations/examples.ts';
import { AccountReview } from './connections/account-examples.ts';
import {
  ConnectionExample, refusalReply, profileReply,
} from './connections/access/profile-responses.ts';

const userField = 'userId';
const legacyProfile = 'legacy';
const rotationCase = 'rotation';
const revocationCase = 'revocation';
const invalidRecord = 'invalid';
const installation = 'test';

const config = testAuthConfig({ expectedOrgId: ConnectionExample.Organisation });
const privateCanary = 'private-custody-canary';
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let binding: Awaited<ReturnType<typeof createStore>>;
let counter = 0;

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
  nats = await natsFixture();
  fga = await openfga();
  storage = await databases();
  binding = await createStore(fga.apiUrl, installation);
  for (const member of [ActorId.Alice, ActorId.Bob, AccessRole.Admin]) {
    await join(member);
  }

  /** Map only a known sign-in identity to a member in the test installation. */
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject === ConnectionExample.Unmapped ? undefined : subject);
  }
  const memberReads = { silo: installation, store: nats.store, binding,
    db: pgDb(storage.queue), feed: { memberId } };
  app = buildServer(config, { memberReads });
}
beforeAll(initialise, 120_000);

/** Release the application and the test services it used. */
async function close()
{
  await app?.close();
  await storage?.close();
  await fga?.close();
  await nats?.close();
}
afterAll(close);

/** Create the signed member session sent to the integration route. */
function headers(memberId: string = ActorId.Alice, orgId: string = ConnectionExample.Organisation)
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
  const url = `/api/my/tools/${serverId}/profiles/${profileId}`;
  return { serverId, profileId, subject, event, data, revision, url };
}

/** Show safe account metadata to the owner without activating external tools. */
async function readsOwnSavedState()
{
  const fixture = await saved();
  const append = vi.spyOn(nats.store, 'append');
  const read = vi.spyOn(nats.store, 'readStream');
  try {
    const response = await app.inject({ url: fixture.url, headers: headers() });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    const jsonCheck = expect(profileReply(response));
    jsonCheck.toEqual({ serverId: fixture.serverId, profileId: fixture.profileId,
      profileRevision: fixture.revision, status: ConnectionExample.Unverified, generation: 1,
      adminBlocked: false, serverAvailable: true, callsAvailable: false });
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain(privateCanary);
    assert.doesNotMatch(response.body, /secret|uid|endpoint|label|Connected|verifiedIdentity/u);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    const mapCheck = expect(read.mock.calls.map(readSubject));
    mapCheck.toEqual([
      fixture.subject, `connection-control-alice-${fixture.serverId}`,
      `mcp-${fixture.serverId}`, ConnectionExample.MemberStream, ConnectionExample.OwnershipStream,
    ]);
  } finally {
    vi.restoreAllMocks();
  }
}

/** Extract the subject from a recorded event store read. */
function readSubject(call: Parameters<typeof nats.store.readStream>)
{
  return call[0];
}
it('lets Alice read only safe saved metadata without a tool grant or any effects', readsOwnSavedState);

/** Withhold another member’s profile and its private history. */
async function refusesOtherPeople()
{
  const fixture = await saved();
  const originalRead = nats.store.readStream.bind(nats.store);

  /** Fail immediately if the route tries to read another member’s profile. */
  function unreadableForeign(subject: string, from?: number, deadline?: number)
  {
    if (subject === fixture.subject) {
      throw new Error(privateCanary);
    }
    return originalRead(subject, from, deadline);
  }
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(unreadableForeign);
  try {
    for (const member of [ActorId.Bob, AccessRole.Admin]) {
      for (const url of [fixture.url, `${fixture.url}-missing`]) {
        const response = await app.inject({ url, headers: headers(member) });
        assert.equal(response.statusCode, 404);
        const jsonCheck = expect(refusalReply(response));
        jsonCheck.toEqual({ status: ConnectionExample.Unconfirmed });
        assert.equal(response.headers['cache-control'], 'no-store');
      }
    }
    const mapCheck = expect(read.mock.calls.map(readSubject));
    mapCheck.not.toContain(fixture.subject);
  } finally {
    vi.restoreAllMocks();
  }
}
it('keeps Alice’s existing, missing and unreadable profiles private from Bob and admins',
  refusesOtherPeople);

/** Refuse extra inputs that could override a private profile lookup. */
async function refusesExtraInput()
{
  const fixture = await saved();
  const cases = [
    { url: fixture.url, headers: {}, code: 401 },
    { url: fixture.url, headers: headers(ActorId.Alice, ConnectionExample.OtherSilo), code: 403 },
    { url: fixture.url, headers: headers(ConnectionExample.Unmapped), code: 403 },
  ];
  for (const key of ['ownerId', userField, 'siloId', 'extra']) {
    cases.push({ url: `${fixture.url}?${key}=alice`, headers: headers(ActorId.Bob), code: 400 });
  }
  for (const request of cases) {
    const response = await app.inject(request);
    assert.equal(response.statusCode, request.code);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Refused });
    assert.equal(response.headers['cache-control'], 'no-store');
  }
  const response = await app.inject({ method: HttpMethod.Read, url: fixture.url,
    headers: { ...headers(), 'content-type': 'application/json' }, payload: { ownerId: ActorId.Alice } });
  assert.equal(response.statusCode, 400);
  assert.equal(response.headers['cache-control'], 'no-store');
}
it('refuses foreign sessions, owner spoofing and extra input', refusesExtraInput);

/** Remove the requester during the lookup and suppress any stale response. */
async function removalWins(failed: boolean)
{
  let removed: ReturnType<typeof envelope> | undefined;
  const fixture = await saved();
  const originalRead = nats.store.readStream.bind(nats.store);

  /** Withdraw membership as the route is reading the account. */
  async function* removeDuringLoad(subject: string, from?: number, deadline?: number)
  {
    for await (const row of originalRead(subject, from, deadline)) {
      yield row;
    }
    if (subject === fixture.subject) {
      const event = envelope(installation, ConnectionExample.MemberStream, ConnectionExample.MemberRemoved,
        { memberId: ActorId.Alice, removedBy: AccessRole.Admin });
      const expectedSequence = await nats.store.head(event.subject);
      await nats.store.append({ event, expectedSequence });
      removed = event;
      if (failed) {
        throw new Error(privateCanary);
      }
    }
  }
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(removeDuringLoad);
  try {
    const response = await app.inject({ url: fixture.url, headers: headers() });
    assert.equal(response.statusCode, 403);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Refused });
    assert.equal(response.headers['cache-control'], 'no-store');
    const missing = await app.inject({ url: `${fixture.url}-missing`, headers: headers() });
    assert.equal(missing.statusCode, 403);
    const missingReceipt = expect(refusalReply(missing));
    missingReceipt.toEqual({ status: ConnectionExample.Refused });
  } finally {
    vi.restoreAllMocks();
    if (removed) {
      const permissions = memberAuthorisation(binding);
      await permissions.handler.handle(removed, pgDb(storage.queue));
    }
    await join(ActorId.Alice);
  }
}
it.each([false, true])('removal during loading wins over record errors (failed=%s)', removalWins);

/** Check current membership once after loading a slow, busy history. */
async function slowRead()
{
  const fixture = await saved();
  const originalRead = nats.store.readStream.bind(nats.store);
  const subjects: string[] = [];

  /** Delay the selected history read beyond the short access window. */
  async function* delayed(subject: string, from?: number, deadline?: number)
  {
    subjects.push(subject);
    if (subject === fixture.subject) {
      assert.ok(deadline! - performance.now() > 2_000);
      await new Promise<void>(wait);
      const event = envelope(installation, 'conversation-busy', 'conversation.closed',
        { conversationId: 'busy', closedBy: ActorId.Alice });
      await nats.seed([event]);
    }
    yield* originalRead(subject, from, deadline);
  }

  /** Release the held history read after the simulated delay. */
  function wait(resolve: () => void)
  {
    setTimeout(resolve, 2_100);
  }
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(delayed);
  const head = vi.spyOn(nats.store, 'head');
  try {
    const response = await app.inject({ url: fixture.url, headers: headers() });
    assert.equal(response.statusCode, 200);
    const membershipIndex = subjects.indexOf(ConnectionExample.MemberStream);
    const serverIndex = subjects.indexOf(`mcp-${fixture.serverId}`);
    assert.ok(membershipIndex > serverIndex);
    const subjectsCheck = expect(subjects);
    subjectsCheck.not.toContain('conversation-busy');
    const headCheck = expect(head);
    headCheck.not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
}
it('loads slow history before its one current-member check despite busy chat activity', slowRead);

/** Read the current profile after a credential rotation, withdrawal or block. */
async function lifecycle(action: string)
{
  const fixture = await saved();
  await saved(fixture.serverId);
  let event: ReturnType<typeof envelope>;
  let expectedStatus: string = ConnectionExample.Unverified;
  let generation: number | null = 1;
  let serverAvailable = true;
  if (action === rotationCase) {
    const activation = { ...fixture.data.activation, generation: 2,
      operationId: `rotate${counter}`, reason: ConnectionExample.RotateToken,
        expectedSequence: fixture.revision };
    event = envelope(installation, fixture.subject, 'connection.refreshed',
      { ...fixture.data, activation }, activation.operationId);
    event.principal = { kind: MessageField.Human, id: ActorId.Alice };
    generation = 2;
  } else if (action === revocationCase) {
    event = envelope(installation, fixture.subject, 'connection.revoked', {
      userId: ActorId.Alice, serverId: fixture.serverId, profile: fixture.profileId,
      revokedBy: ActorId.Alice, reason: ConnectionExample.OwnerRequested, expectedSequence: fixture.revision,
    });
    expectedStatus = ConnectionExample.Unavailable;
    generation = null;
    serverAvailable = false;
  } else if (action === ConnectionExample.Disable) {
    event = envelope(installation, `connection-control-alice-${fixture.serverId}`,
      ConnectionExample.BlockedAccount, {
      userId: ActorId.Alice, serverId: fixture.serverId, profile: fixture.profileId,
      disabledBy: AccessRole.Admin, reason: ConnectionExample.BlockedByAdmin, expectedSequence: 0,
    });
  } else {
    event = envelope(installation, `mcp-${fixture.serverId}`, 'mcp.server_registered', {
      serverId: fixture.serverId, kind: AccountReview.Remote, locator: 'https://replacement.test/mcp',
      registeredBy: AccessRole.Admin,
    });
    serverAvailable = false;
  }
  await nats.seed([event]);
  const revision = await nats.store.head(fixture.subject);
  const append = vi.spyOn(nats.store, 'append');
  try {
    for (let repeat = 0; repeat < 2; repeat += 1) {
      const response = await app.inject({ url: fixture.url, headers: headers() });
      assert.equal(response.statusCode, 200);
      const jsonCheck = expect(profileReply(response));
      jsonCheck.toEqual({ serverId: fixture.serverId, profileId: fixture.profileId,
        profileRevision: revision, status: expectedStatus, generation,
        adminBlocked: action === ConnectionExample.Disable, serverAvailable, callsAvailable: false });
      const bodyCheck = expect(response.body);
      bodyCheck.not.toContain(privateCanary);
    }
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
}
it.each([rotationCase, revocationCase, ConnectionExample.Disable, 'replacement'])(
  'rebuilds exact %s facts from history without selecting another account or releasing', lifecycle);

/** Distinguish a missing profile from a failed account lookup. */
async function legacyAndFailure(kind: string)
{
  const fixture = await saved();
  const originalRead = nats.store.readStream.bind(nats.store);

  /** Replay the selected legacy record without changing later records. */
  async function* legacy(subject: string, from?: number, deadline?: number)
  {
    for await (const row of originalRead(subject, from, deadline)) {
      if (subject === fixture.subject) {
        let data: EventPayload = { userId: ActorId.Alice, serverId: fixture.serverId,
          profile: fixture.profileId, secretRef: `secret:${privateCanary}` };
        if (kind === invalidRecord) {
          data = { ...fixture.data, activation: { ...fixture.data.activation, uid: '' } };
        } else if (kind === ConnectionExample.OtherSilo) {
          data = { ...fixture.data, userId: ActorId.Bob };
        }
        yield { ...row, event: { ...row.event, data } };
      } else {
        yield row;
      }
    }
  }
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(legacy);
  try {
    const response = await app.inject({ url: fixture.url, headers: headers() });
    if (kind === ConnectionExample.OtherSilo) {
      assert.equal(response.statusCode, 404);
      const jsonCheck = expect(refusalReply(response));
      jsonCheck.toEqual({ status: ConnectionExample.Unconfirmed });
    } else {
      assert.equal(response.statusCode, 200);
      const jsonCheck = expect(profileReply(response));
      jsonCheck.toEqual({ serverId: fixture.serverId, profileId: fixture.profileId,
        profileRevision: fixture.revision, status: ConnectionExample.Unavailable, generation: null,
        adminBlocked: false, serverAvailable: false, callsAvailable: false });
    }
    const histories = [fixture.subject, `connection-control-alice-${fixture.serverId}`,
      `mcp-${fixture.serverId}`];
    for (const failedSubject of histories) {

      /** Simulate an unavailable account read with a private diagnostic. */
      function failed(subject: string, from?: number, deadline?: number)
      {
        if (subject === failedSubject) {
          throw new Error(privateCanary);
        }
        return originalRead(subject, from, deadline);
      }
      read.mockImplementation(failed);
      const unavailable = await app.inject({ url: fixture.url, headers: headers() });
      assert.equal(unavailable.statusCode, 503);
      const jsonCheck = expect(refusalReply(unavailable));
      jsonCheck.toEqual({ status: ConnectionExample.Unavailable });
      assert.equal(unavailable.headers['cache-control'], 'no-store');
    }
  } finally {
    vi.restoreAllMocks();
  }
}
it.each([legacyProfile, invalidRecord, ConnectionExample.OtherSilo])(
  'never enables %s records and sanitises failed profile, control and server reads', legacyAndFailure);
