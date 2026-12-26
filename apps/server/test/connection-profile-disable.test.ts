/** @file Check administrator blocks, access changes and recovery of lost profile replies. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { OpenFgaClient } from '@openfga/sdk';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';

import type { EventPayload } from '@opencrane/events-definitions/types';
import * as custody from '@opencrane/secrets/connection-custody';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { catalogueDigest } from '@opencrane/events/mcp-catalogue';
import { saveBearerConnection } from '@opencrane/models/bearer-connections';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { pgDb } from '@opencrane/projections/postgres';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import {
  shortDuplicateWindowFixture, waitForDuplicateWindow,
} from './support/process/events/duplicate-window.ts';
import { buildServer } from '../src/server.ts';
import {
  AccessRole, ActorId, SharedEvent, MessageField, HttpMethod,
} from './conversations/examples.ts';
import { AccountReview, AccountCommand } from './connections/account-examples.ts';
import {
  ConnectionExample, checkPrivacy, refusalReply, adminReply, commandReply, changeReply,
} from './connections/access/profile-responses.ts';

const actorField = 'actor';
const payloadField = 'payload';
const demotedMember = 'demoted';
const accessDenied = 'denied';
const failedRequest = 'failed';
const accessFailure = 'iam failed';
const installation = 'test';
const configurationCase = 'configuration';
const originField = 'origin';
const rotateKey = 'rotate';
const stagedRecord = 'staged';
const staleChoice = 'stale';
const successfulRequest = 'success';

const config = testAuthConfig({ expectedOrgId: ConnectionExample.Organisation });
const privateCanary = 'private-custody-canary';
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
  nats = await shortDuplicateWindowFixture();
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
    return Promise.resolve(subject === ConnectionExample.Unmapped ? undefined : subject.replace('session-', ''));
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
  return { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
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

/** Submit the change and check that no private credential reached the response or logs. */
async function post(url: string, payload: object | string, requestHeaders = headers())
{
  const request = { method: HttpMethod.Write, url: `${url}/disable`, payload,
    headers: requestHeaders };
  const response = await app.inject(request);
  checkPrivacy(response, logs, privateCanary);
  return response;
}

/** Load the current control and profile revisions before changing access. */
async function metadata(url: string)
{
  const response = await app.inject({ url, headers: headers() });
  checkPrivacy(response, logs, privateCanary);
  assert.equal(response.statusCode, 200);
  return adminReply(response);
}

/** Read the outgoing address regardless of how the request was constructed. */
function requestUrl(input: Parameters<typeof fetch>[0])
{
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}
const input = { changeRef: ConnectionExample.Disable, expectedSequence: 0 };

/** Recover the original saved receipt after a restart and a lost reply. */
async function recover(actor: string, lost: boolean)
{
  const fixture = await saved();
  const before = await metadata(fixture.url);
  assert.equal(before.controlRevision, 0);
  assert.equal(before.profileRevision, fixture.revision);
  const command = { ...input, expectedSequence: before.controlRevision };
  const append = nats.store.append.bind(nats.store);

  /** Save the change before simulating a lost acknowledgement. */
  async function loseReply(request: Parameters<typeof append>[0]): Promise<never>
  {
    await append(request);
    throw new Error(privateCanary);
  }
  const noCustody = vi.spyOn(custody, 'connectionCustody');
  const fetch = vi.spyOn(globalThis, 'fetch');
  const writes = vi.spyOn(nats.store, 'append');
  if (lost) {
    writes.mockImplementationOnce(loseReply);
  }
  const response = await post(fixture.url, command, headers(`session-${actor}`));
  assert.equal(response.statusCode, lost ? 503 : 200);
  assert.equal(writes.mock.calls.length, 1);
  writes.mockRestore();
  await waitForDuplicateWindow(nats);
  await app.close();
  app = startApp();
  const position = await nats.store.head();
  const noAppend = vi.spyOn(nats.store, 'append');
  const rows = await history(nats.store, `connection-control-alice-${fixture.serverId}`, installation);
  assert.equal(rows.length, 1);
  const receipt = { status: ConnectionExample.Disabled, sequence: rows[0]!.sequence,
    changeRef: ConnectionExample.Disable };
  const status = await app.inject({ url: `${fixture.url}/disable/changes/disable`,
    headers: headers(`session-${actor}`) });
  checkPrivacy(status, logs, privateCanary);
  assert.equal(status.statusCode, 200);
  const jsonCheck = expect(changeReply(status));
  jsonCheck.toMatchObject({ status: ConnectionExample.Confirmed, changeRef: ConnectionExample.Disable,
    eventId: rows[0]!.event.id, sequence: rows[0]!.sequence, action: ConnectionExample.Disable,
    adminBlocked: true });
  jsonCheck.toMatchObject({ eventId: rows[0]!.event.id,
    sequence: rows[0]!.sequence });
  assert.equal(await nats.store.head(), position);
  const noAppendCheck = expect(noAppend);
  noAppendCheck.not.toHaveBeenCalled();
  const retry = await post(fixture.url, command, headers(`session-${actor}`));
  assert.equal(retry.statusCode, 200);
  const repeatedReceipt = expect(commandReply(retry));
  repeatedReceipt.toEqual(receipt);
  if (!lost) {
    const jsonCheck = expect(commandReply(response));
    jsonCheck.toEqual(receipt);
  }
  const eventCheck = expect(rows[0]!.event);
  eventCheck.toMatchObject({ type: ConnectionExample.BlockedAccount,
    principal: { kind: MessageField.Human, id: actor }, data: { userId: ActorId.Alice,
      serverId: fixture.serverId, profile: fixture.profileId, expectedSequence: 0,
      disabledBy: actor, reason: ConnectionExample.BlockedByAdmin } });
  for (const changed of [{ ...command, expectedSequence: receipt.sequence },
    { ...command, changeRef: 'other' }]) {
    const refused = await post(fixture.url, changed, headers(actor));
    assert.equal(refused.statusCode, 503);
    const jsonCheck = expect(refusalReply(refused));
    jsonCheck.toEqual({ status: ConnectionExample.Unavailable });
  }
  const replacement = await saved(fixture.serverId);
  const changedTarget = await post(replacement.url, command, headers(actor));
  assert.equal(changedTarget.statusCode, 503);
  const read = await app.inject({ url: replacement.url, headers: headers() });
  const readBack = expect(adminReply(read));
  readBack.toMatchObject({ controlRevision: receipt.sequence,
    adminBlocked: true, status: ConnectionExample.Unverified, callsAvailable: false });
  const original = await app.inject({ url: `${fixture.url}/disable/changes/disable`,
    headers: headers(`session-${actor}`) });
  assert.equal(original.statusCode, 200);
  const originalReply = expect(changeReply(original));
  originalReply.toMatchObject({ eventId: rows[0]!.event.id,
    sequence: receipt.sequence, adminBlocked: true });
  assert.equal(await nats.store.head(fixture.subject), fixture.revision);
  const noAppendCheckAgain = expect(noAppend);
  noAppendCheckAgain.not.toHaveBeenCalled();
  const noCustodyCheck = expect(noCustody);
  noCustodyCheck.not.toHaveBeenCalled();
  // Allow only the existing permission service to receive HTTP calls.
  for (const [url] of fetch.mock.calls) {
    const target = requestUrl(url);
    assert.ok(target.startsWith(fga.apiUrl));
  }
  // Seeding the replacement adds its profile and four server events only.
  assert.equal(await nats.store.head(), position + 5);
}
it.each([[AccessRole.Admin, false], [AccessRole.Owner, false], [AccessRole.Admin, true]] as const)(
  'saves once for %s and recovers after deduplication expiry (lost: %s)', recover);

/** Withhold a saved change when the requester cannot inspect the account. */
async function statusRefusals()
{
  const fixture = await saved();
  assert.equal((await post(fixture.url, input)).statusCode, 200);
  const base = `${fixture.url}/disable/changes/`;
  const writes = vi.spyOn(nats.store, 'append');
  const noCustody = vi.spyOn(custody, 'connectionCustody');
  for (const actor of [ActorId.Alice, ActorId.Bob, ConnectionExample.Unmapped]) {
    for (const changeRef of [ConnectionExample.Disable, ConnectionExample.Missing]) {
      const response = await app.inject({ url: `${base}${changeRef}`, headers: headers(actor) });
      assert.equal(response.statusCode, 403);
      const jsonCheck = expect(refusalReply(response));
      jsonCheck.toEqual({ status: ConnectionExample.Refused });
      checkPrivacy(response, logs, privateCanary);
    }
  }
  const foreign = await app.inject({ url: `${base}disable`,
    headers: headers(AccessRole.Admin, ConnectionExample.OtherSilo) });
  assert.equal(foreign.statusCode, 403);
  for (const changeRef of [ConnectionExample.Missing, 'disable-other']) {
    const response = await app.inject({ url: `${base}${changeRef}`, headers: headers() });
    assert.equal(response.statusCode, 404);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  }
  const otherAdmin = await app.inject({ url: `${base}disable`, headers: headers(AccessRole.Owner) });
  assert.equal(otherAdmin.statusCode, 404);
  const writesCheck = expect(writes);
  writesCheck.not.toHaveBeenCalled();
  const noCustodyCheck = expect(noCustody);
  noCustodyCheck.not.toHaveBeenCalled();
}
it('keeps bindings private and confirms only the original actor and reference', statusRefusals);

/** Refuse to confirm a change against a substituted original request. */
async function rejectsChangedOriginal(field: string)
{
  const fixture = await saved();
  assert.equal((await post(fixture.url, input)).statusCode, 200);
  const controlSubject = `connection-control-alice-${fixture.serverId}`;
  const read = nats.store.readStream.bind(nats.store);

  /** Alter only the selected part of the original record during replay. */
  async function* changed(subject: string, from?: number, deadline?: number)
  {
    for await (const row of read(subject, from, deadline)) {
      if (subject !== controlSubject) {
        yield row;
        continue;
      }
      const event = structuredClone(row.event);
      if (field === actorField) {
        event.principal = { kind: MessageField.Human, id: AccessRole.Owner };
      } else if (field === payloadField) {
        event.data = { ...fixture.data, profile: 'other' };
      }
      yield { ...row, event };
    }
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(changed);
  const response = await app.inject({ url: `${fixture.url}/disable/changes/disable`,
    headers: headers() });
  assert.equal(response.statusCode, 404);
  const jsonCheck = expect(refusalReply(response));
  jsonCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  checkPrivacy(response, logs, privateCanary);
}
it.each([actorField, payloadField])(
  'does not confirm a changed original %s', rejectsChangedOriginal);

/** Keep an unrelated account change separate from this receipt. */
async function unrelatedProfileChange()
{
  const fixture = await saved();
  assert.equal((await post(fixture.url, input)).statusCode, 200);
  const rotation = envelope(installation, fixture.subject, 'connection.refreshed', {
    ...fixture.data, activation: { ...fixture.data.activation, generation: 2,
      operationId: 'unrelated', reason: ConnectionExample.RotateToken,
      expectedSequence: fixture.revision } }, 'unrelated');
  rotation.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([rotation]);
  const response = await app.inject({ url: `${fixture.url}/disable/changes/unrelated`,
    headers: headers() });
  assert.equal(response.statusCode, 404);
  const jsonCheck = expect(refusalReply(response));
  jsonCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  checkPrivacy(response, logs, privateCanary);
  const original = await app.inject({ url: `${fixture.url}/disable/changes/disable`,
    headers: headers() });
  assert.equal(original.statusCode, 200);
  const originalReceipt = expect(changeReply(original));
  originalReceipt.toMatchObject({ status: ConnectionExample.Confirmed, changeRef: ConnectionExample.Disable,
    profileStatus: ConnectionExample.Unverified, adminBlocked: true });
}
it('does not treat a later profile change as the disable command', unrelatedProfileChange);

/** Retain the original block receipt after a later revocation. */
async function originalAfterRevoke()
{
  const fixture = await saved();
  assert.equal((await post(fixture.url, input)).statusCode, 200);
  const revoked = envelope(installation, fixture.subject, 'connection.revoked', {
    userId: ActorId.Alice, serverId: fixture.serverId, profile: fixture.profileId,
    revokedBy: ActorId.Alice, reason: ConnectionExample.OwnerRequested, expectedSequence: fixture.revision,
  });
  await nats.seed([revoked]);
  const response = await app.inject({ url: `${fixture.url}/disable/changes/disable`,
    headers: headers() });
  assert.equal(response.statusCode, 200);
  const jsonCheck = expect(changeReply(response));
  jsonCheck.toMatchObject({ status: ConnectionExample.Confirmed, changeRef: ConnectionExample.Disable,
    profileStatus: ConnectionExample.Unavailable, adminBlocked: true });
  checkPrivacy(response, logs, privateCanary);
}
it('keeps the original disable when the profile is later revoked', originalAfterRevoke);

/** Confirm current access even when loading a past change fails. */
async function statusHistoryAndAccess(outcome: string)
{
  const fixture = await saved();
  assert.equal((await post(fixture.url, input)).statusCode, 200);
  const read = nats.store.readStream.bind(nats.store);
  let changed: ReturnType<typeof envelope> | undefined;

  /** Control when the route sees an intervening event or failed read. */
  async function* load(subject: string, from?: number, deadline?: number)
  {
    if (subject === fixture.subject) {
      assert.ok(deadline! - performance.now() > 2_000);
      if (outcome === ConnectionExample.Removed || outcome === demotedMember) {
        const type = outcome === ConnectionExample.Removed ? ConnectionExample.MemberRemoved : SharedEvent.MemberRoleChanged;
        const data = outcome === ConnectionExample.Removed
          ? { memberId: AccessRole.Admin, removedBy: AccessRole.Owner }
          : { memberId: AccessRole.Admin, previousRole: AccessRole.Admin, newRole: AccessRole.Member,
            changedBy: AccessRole.Owner };
        changed = envelope(installation, ConnectionExample.AdminStream, type, data);
        await nats.seed([changed]);
      }
      if (outcome === failedRequest || outcome === ConnectionExample.Removed) {
        throw new Error(privateCanary);
      }
      if (outcome === ConnectionExample.SlowRead || outcome === demotedMember) {
        await delay(2_100);
      }
    }
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(load);
  if (outcome === accessFailure) {
    const client = new OpenFgaClient(binding);
    const check = client.check.bind(client);

    /** Fail the permission check without returning the internal cause to the requester. */
    async function unavailable(...args: Parameters<typeof check>)
    {
      if (args[0].relation === AccessRole.Admin) {
        throw new Error(privateCanary);
      }
      return check(...args);
    }
    const checkSpy = vi.spyOn(OpenFgaClient.prototype, 'check');
    checkSpy.mockImplementation(unavailable);
  }
  const response = await app.inject({ url: `${fixture.url}/disable/changes/disable`,
    headers: headers() });
  const refused = outcome === ConnectionExample.Removed || outcome === demotedMember;
  let expectedStatus = 200;
  if (refused) {
    expectedStatus = 403;
  } else if (outcome === failedRequest || outcome === accessFailure) {
    expectedStatus = 503;
  }
  assert.equal(response.statusCode, expectedStatus);
  if (response.statusCode !== 200) {
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: refused ? ConnectionExample.Refused : ConnectionExample.Unavailable });
  }
  checkPrivacy(response, logs, privateCanary);
  vi.restoreAllMocks();
  if (changed) {
    const permissions = memberAuthorisation(binding);
    await permissions.handler.handle(changed, pgDb(storage.queue));
    await join(AccessRole.Admin);
  }
}
it.each([failedRequest, accessFailure, ConnectionExample.SlowRead, ConnectionExample.Removed,
  demotedMember])(
  'checks current admin access after %s status history', statusHistoryAndAccess);

/** Reject a member who cannot administer the account. */
async function refusedActor(actor: string, outcome: string)
{
  const fixture = await saved();
  const read = nats.store.readStream.bind(nats.store);

  /** Control when the route sees an intervening event or failed read. */
  async function* load(subject: string, from?: number, deadline?: number)
  {
    if (subject === fixture.subject) {
      if (outcome === ConnectionExample.Missing) {
        return;
      }
      if (outcome === failedRequest) {
        throw new Error(privateCanary);
      }
    }
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(load);
  const writes = vi.spyOn(nats.store, 'append');
  let requestHeaders = headers(actor);
  if (actor === ConnectionExample.OtherSilo) {
    requestHeaders = headers(AccessRole.Admin, ConnectionExample.OtherSilo);
  }
  if (actor === originField) {
    requestHeaders = { ...headers(), origin: 'https://foreign.test' };
  }
  const response = await post(fixture.url, input, requestHeaders);
  assert.equal(response.statusCode, 403);
  const jsonCheck = expect(refusalReply(response));
  jsonCheck.toEqual({ status: ConnectionExample.Refused });
  const writesCheck = expect(writes);
  writesCheck.not.toHaveBeenCalled();
}
const refusals: [string, string][] = [];
for (const actor of [ActorId.Alice, ActorId.Bob, ConnectionExample.Unmapped,
  ConnectionExample.Unconfirmed, ConnectionExample.OtherSilo, originField]) {
  for (const outcome of ['saved', ConnectionExample.Missing, failedRequest]) {
    refusals.push([actor, outcome]);
  }
}
it.each(refusals)('refuses %s with %s history without target details', refusedActor);

/** Check when a write or retry revalidates the administrator’s grant. */
async function permissionOrdering(outcome: string, retry: boolean)
{
  const fixture = await saved();
  if (retry) {
    assert.equal((await post(fixture.url, input)).statusCode, 200);
  }
  const position = await nats.store.head();
  const read = nats.store.readStream.bind(nats.store);
  const client = new OpenFgaClient(binding);
  const check = client.check.bind(client);
  let prepared = false;
  let checks = 0;
  let changed: ReturnType<typeof envelope> | undefined;

  /** Control when the route sees an intervening event or failed read. */
  async function* load(subject: string, from?: number, deadline?: number)
  {
    assert.doesNotMatch(subject, /^conversation-/u);
    if (subject === fixture.subject) {
      assert.ok(deadline! - performance.now() > 2_000);
      prepared = true;
      if (outcome.startsWith(ConnectionExample.Removed) || outcome === demotedMember) {
        let type: string = ConnectionExample.MemberRemoved;
        let data: EventPayload = { memberId: AccessRole.Admin, removedBy: AccessRole.Owner };
        if (outcome === demotedMember) {
          type = SharedEvent.MemberRoleChanged;
          data = { memberId: AccessRole.Admin, previousRole: AccessRole.Admin,
            newRole: AccessRole.Member, changedBy: AccessRole.Owner };
        }
        changed = envelope(installation, ConnectionExample.AdminStream, type, data);
        await nats.seed([changed]);
      }
      if (outcome.includes(failedRequest)) {
        throw new Error(privateCanary);
      }
      if (outcome.includes(ConnectionExample.Missing)) {
        return;
      }
      if (outcome === ConnectionExample.SlowRead) {
        await delay(2_100);
      }
    }
    yield* read(subject, from, deadline);
  }

  /** Observe or interrupt the authority check for this request. */
  async function permission(...args: Parameters<typeof check>)
  {
    if (args[0].relation === AccessRole.Admin) {
      assert.equal(prepared, true);
      checks += 1;
      if (checks > 1) {
        throw new Error(privateCanary);
      }
      if (outcome === accessDenied) {
        return { ...await check(...args), allowed: false };
      }
    }
    return check(...args);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(load);
  const checkSpy = vi.spyOn(OpenFgaClient.prototype, 'check');
  checkSpy.mockImplementation(permission);
  const writes = vi.spyOn(nats.store, 'append');
  let expected = 503;
  if (outcome.startsWith(ConnectionExample.Removed) || outcome === demotedMember || outcome === accessDenied) {
    expected = 403;
  } else if (outcome === successfulRequest || outcome === ConnectionExample.SlowRead) {
    expected = 200;
  }
  const command = { ...input };
  if (outcome === staleChoice) {
    command.expectedSequence = fixture.revision;
  }
  try {
    const response = await post(fixture.url, command);
    assert.equal(response.statusCode, expected);
    assert.equal(checks, changed ? 0 : 1);
    if (expected !== 200) {
      const jsonCheck = expect(refusalReply(response));
      jsonCheck.toEqual({ status: expected === 403 ? ConnectionExample.Refused : ConnectionExample.Unavailable });
      const writesCheck = expect(writes);
      writesCheck.not.toHaveBeenCalled();
      assert.equal(await nats.store.head(), position + (changed ? 1 : 0));
    } else {
      assert.equal(writes.mock.calls.length, retry ? 0 : 1);
      if (!retry) {
        const responseCheck = expect(writes.mock.calls[0]![0]);
        responseCheck.toMatchObject({ expectedSequence: 0,
          event: { subject: `connection-control-alice-${fixture.serverId}` } });
      }
    }
  } finally {
    vi.restoreAllMocks();
    if (changed) {
      const permissions = memberAuthorisation(binding);
      await permissions.handler.handle(changed, pgDb(storage.queue));
      await join(AccessRole.Admin);
    }
  }
}
const ordering: [string, boolean][] = [];
for (const outcome of [successfulRequest, failedRequest, ConnectionExample.Missing, staleChoice,
  accessDenied, ConnectionExample.SlowRead,
  ConnectionExample.Removed, 'removed failed', 'removed missing', demotedMember]) {
  ordering.push([outcome, false]);
  if (outcome.startsWith(ConnectionExample.Removed) || outcome === demotedMember || outcome === accessDenied) {
    ordering.push([outcome, true]);
  }
}
it.each(ordering)('checks access after %s history (saved retry: %s)', permissionOrdering);

/** Reject a malformed or unexpected field before changing a profile. */
async function strictInput()
{
  const fixture = await saved();
  const position = await nats.store.head();
  for (const patch of [{ action: ConnectionExample.Revoke }, { userId: AccessRole.Admin },
    { serverId: 'other' },
    { profileId: 'other' }, { reason: privateCanary }, { changeRef: '' },
    { changeRef: 'bad ref' }, { changeRef: 'x'.repeat(201) },
    { expectedSequence: -1 }, { expectedSequence: 0.5 }]) {
    assert.equal((await post(fixture.url, { ...input, ...patch })).statusCode, 400);
  }
  const query = await app.inject({ method: HttpMethod.Write, url: `${fixture.url}/disable?extra=value`,
    payload: input, headers: headers() });
  checkPrivacy(query, logs, privateCanary);
  assert.equal(query.statusCode, 400);
  const jsonHeaders = { ...headers(), 'content-type': 'application/json' };
  for (const payload of ['{', 'null', '[]']) {
    assert.equal((await post(fixture.url, payload, jsonHeaders)).statusCode, 400);
  }
  assert.equal((await post(fixture.url, 'x'.repeat(4097), jsonHeaders)).statusCode, 413);
  assert.equal((await post(fixture.url, input, { ...headers(), cookie: '' })).statusCode, 401);
  for (const origin of ['', `${headers().origin}/`]) {
    assert.equal((await post(fixture.url, input, { ...headers(), origin })).statusCode, 403);
  }
  assert.equal(await nats.store.head(), position);
}
it('requires bounded strict JSON, empty query, a session and exact Origin', strictInput);

/** Reject an invalid path component before the route can load credentials. */
async function strictParameters(patch: object)
{
  const fixture = await saved();
  await app.close();
  app = startApp();

  /** Substitute the selected saved record while preserving the rest of the stream. */
  function replace(request: FastifyRequest)
  {
    request.params = { userId: ActorId.Alice, serverId: fixture.serverId,
      profileId: fixture.profileId, ...patch };
    return Promise.resolve();
  }
  app.addHook('onRequest', replace);
  const writes = vi.spyOn(nats.store, 'append');
  try {
    assert.equal((await post(fixture.url, input)).statusCode, 400);
    const writesCheck = expect(writes);
    writesCheck.not.toHaveBeenCalled();
  } finally {
    await app.close();
    app = startApp();
  }
}
it.each([{ userId: 'bad id' }, { userId: 'x'.repeat(201) }, { serverId: 'x'.repeat(201) },
  { profileId: 'x'.repeat(201) }, { extra: 'value' }])('refuses invalid path %j', strictParameters);

/** Race an account block against creation or replacement of a credential. */
async function competingSave(action: typeof rotateKey | typeof AccountCommand.Create, disableFirst: boolean)
{
  const fixture = await saved();
  const command = { action, serverId: fixture.serverId, connectionId: 'installed',
    profileId: fixture.profileId, changeRef: 'replacement', expectedSequence: fixture.revision,
    expectedGeneration: 1, appendUntil: Date.now() + 60_000 };
  if (action === AccountCommand.Create) {
    command.profileId = 'replacement';
    command.expectedSequence = 0;
    command.expectedGeneration = 0;
  }

  /** Return the identity of a staged replacement without publishing a credential. */
  function stage()
  {
    const result = { status: stagedRecord, identity: {
      reference: 'replacement', uid: 'replacement', resourceVersion: '1' } } as const;
    return Promise.resolve(result);
  }
  const adapter = { stage };
  const database = pgDb(storage.queue);

  /** Submit the competing credential change through its normal checks. */
  async function save()
  {
    return saveBearerConnection(nats.store, binding, ActorId.Alice, adapter,
      command, privateCanary, database);
  }
  const append = nats.store.append.bind(nats.store);

  /** Complete the competing command immediately before the pending append. */
  async function interleave(request: Parameters<typeof append>[0])
  {
    writes.mockRestore();
    if (disableFirst) {
      assert.equal((await post(fixture.url, input)).statusCode, 200);
    } else {
      await save();
    }
    return append(request);
  }
  const writes = vi.spyOn(nats.store, 'append');
  writes.mockImplementationOnce(interleave);
  if (disableFirst) {
    await assert.rejects(save(), /Connection append unconfirmed/u);
    const subject = `connection-alice-${command.serverId}-${command.profileId}`;
    assert.equal(await nats.store.head(subject), command.expectedSequence);
  } else {
    assert.equal((await post(fixture.url, input)).statusCode, 200);
  }
  const rows = await history(nats.store, `connection-control-alice-${fixture.serverId}`, installation);
  assert.equal(rows.length, 1);
  await assert.rejects(save(), /Connection disabled/u);
  command.action = AccountCommand.Create;
  command.profileId = 'later';
  command.expectedSequence = 0;
  command.expectedGeneration = 0;
  await assert.rejects(save(), /Connection disabled/u);
}
it.each([[rotateKey, true], [AccountCommand.Create, true], [rotateKey, false], [AccountCommand.Create,
  false]] as const)(
  'keeps the block across concurrent %s (disable first: %s)', competingSave);

/** Check that incomplete account setup cannot grant permission to disable a profile. */
async function missingSetup(kind: string)
{
  const fixture = await saved();
  await app.close();

  /** Map only a known sign-in identity to a member in the test installation. */
  function memberId(): never
  {
    throw new Error(privateCanary);
  }
  const memberReads = { silo: installation, store: nats.store, binding,
    db: pgDb(storage.queue), feed: { memberId } };
  if (kind === ConnectionExample.SiloField) {
    memberReads.silo = ConnectionExample.OtherSilo;
  }
  if (kind === configurationCase) {
    app = buildServer(config, { logDestination: { write } });
  } else {
    app = buildServer(config, { memberReads, logDestination: { write } });
  }
  try {
    const response = await post(fixture.url, input);
    assert.equal(response.statusCode, kind === ConnectionExample.SiloField ? 403 : 503);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: kind === ConnectionExample.SiloField ? ConnectionExample.Refused : ConnectionExample.Unavailable });
  } finally {
    await app.close();
    app = startApp();
  }
}
it.each([configurationCase, ConnectionExample.SiloField, 'lookup'])('keeps %s failure private',
  missingSetup);

/** Require two concurrent requests to share one saved block and reply. */
async function simultaneousDisables()
{
  const fixture = await saved();
  const append = nats.store.append.bind(nats.store);
  const ready = Promise.withResolvers<void>();
  let attempts = 0;

  /** Wait for both requests before allowing their writes to compete. */
  async function together(command: Parameters<typeof append>[0])
  {
    attempts += 1;
    if (attempts === 2) {
      ready.resolve();
    }
    await ready.promise;
    return append(command);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(together);
  const requests = [post(fixture.url, input), post(fixture.url, input)];
  const [first, second] = await Promise.all(requests);
  assert.equal(first!.statusCode, 200);
  assert.equal(second!.statusCode, 200);
  const jsonCheck = expect(commandReply(second!));
  jsonCheck.toEqual(commandReply(first!));
  const rows = await history(nats.store, `connection-control-alice-${fixture.serverId}`, installation);
  assert.equal(rows.length, 1);
}
it('saves one block when two HTTP requests reach append together', simultaneousDisables);
