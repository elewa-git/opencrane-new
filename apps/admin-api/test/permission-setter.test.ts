/** @file Exercise isolated Admin listeners against one real membership and policy history. */

import { rejects } from 'node:assert/strict';

import { afterEach, assert, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { loadAuthConfig } from '@opencrane/auth/config';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz-fixture';
import { configuredWebsiteClient } from '@opencrane/computers-website-permissions/configuration';
import { WebsiteService } from '@opencrane/computers-website-permissions/roles';
import type { WebsiteConnection } from '@opencrane/computers-website-permissions/transport.types';
import { wireSubject } from '@opencrane/event-store/contract';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { appendEvent, event, natsFixture } from '@opencrane/nats-broker-fixture';
import { egressDomainsStateSchema } from '@opencrane/protocol-computers-destinations';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { createLogger } from '@opencrane/observability';
import { members } from '@opencrane/projections-people-members';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import type {
  CheckWebsitePermission, WebsitePermissionReply, WebsitePermissionRequest,
} from '@opencrane/protocol-computers-destinations/approval.types';

import { localService } from '../../../infra/dev-stack/test/service-name.ts';
import {
  testWebsitePermission, testWebsiteServices, websiteChannels,
} from '../../../infra/dev-stack/test/website-permission.ts';
import { startAdminApi, startCheckedAdminApi } from '../src/permission-setter/listener.ts';
import { startWebsiteAdminApi } from '../src/permission-setter/website-client.ts';
import { launchAdmin } from './process.ts';

afterEach(vi.restoreAllMocks);

const organisation = { expectedOrgId: 'org-acme' };
const config = testAuthConfig(organisation);
const signedIn = sessionCookie(config);
const origin = 'https://app.example.test';
const domainPath = '/api/org/egress/domains';
const administrator = 'admin';
const ordinaryMember = 'member';
const siloId = 'test';
const projectionUser = 'projection';
const saveWebsites = 'egress.domains_set';
const publish = 'publish';
const account = 'owner';
const fixtureDeadlineMs = 120_000;

/** Only the account in the signed browser cookie may act as Alice. */
function memberId(silo: string, issuer: string, subject: string): Promise<string | undefined>
{
  if (silo === siloId && issuer === config.issuerUrl && subject === account)
    return Promise.resolve('alice');
  return Promise.resolve(undefined);
}

/** Save Alice's appointment and apply it to the authorisation service before the first request. */
async function services()
{
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const access = await openfga();
  const closeAccess = access.close.bind(access);
  onTestFinished(closeAccess);
  const databasesForTest = await databases();
  const closeDatabases = databasesForTest.close.bind(databasesForTest);
  onTestFinished(closeDatabases);
  const binding = await createStore(access.apiUrl, siloId);
  const db = pgDb(databasesForTest.queue);
  const identity = { issuer: config.issuerUrl, sub: account };
  const human = 'human' as const;
  const principal = { kind: human, id: account };
  const data = {
    memberId: 'alice', role: administrator, displayName: 'Alice', email: 'alice@example.test',
    identity, invitationId: 'invite-alice',
  };
  const joined = { ...event('joined'), data, principal };
  const command = { event: joined, expectedSequence: 0 };
  const saved = await nats.store.append(command);
  assert.equal(saved.status, 'appended');
  const membership = memberAuthorisation(binding);
  await membership.handler.handle(joined, db);
  const permissions = { silo: binding.silo, store: nats.store, db, binding, feed: { memberId } };
  const database = databasesForTest.queue.options.connectionString;
  if (!database)
    throw new Error('Missing test database address');
  const env = {
    ...nats.env(),
    PORT: '0',
    LOG_LEVEL: 'info',
    DATABASE_URL: database,
    SILO_ID: binding.silo,
    OPENFGA_API_URL: binding.apiUrl,
    OPENFGA_STORE_ID: binding.storeId,
    OPENFGA_MODEL_ID: binding.authorizationModelId,
    OIDC_EXPECTED_ORG_ID: organisation.expectedOrgId,
    OIDC_CLIENT_ID: config.clientId,
    OIDC_ISSUER_URL: config.issuerUrl,
    OIDC_REDIRECT_URI: config.redirectUri,
    OIDC_COOKIE_SECRET: config.cookieSecret,
  };

  /** Allow a test to stop only the read-only connection used by Approver. */
  async function approvalReader()
  {
    const connection = await nats.client(projectionUser);
    const reader = await createEventStore(connection);
    return { reader, connection };
  }

  return { permissions, env, reader: nats.reader, approvalReader };
}

/** Each replica owns a different socket and borrows the same silo connections. */
async function listen(permissions: GroupOptions, readOnly = false): Promise<string>
{
  const settings = { auth: config, permissions, readOnly, port: 0 };
  const service = await startAdminApi(settings);
  const close = service.close.bind(service);
  onTestFinished(close);
  const address = new URL(service.url);
  assert.equal(address.hostname, '127.0.0.1');
  return service.url;
}

/** Repeat exactly the same browser command on either listener. */
function write(url: string, browserOrigin = origin): Promise<Response>
{
  const headers = { ...signedIn, origin: browserOrigin, 'content-type': 'application/json' };
  const payload = { domains: ['Example.COM'], expectedSequence: 0, commandId: 'save-domains' };
  const request = { method: 'POST', headers, body: JSON.stringify(payload) };
  return fetch(url + domainPath, request);
}

/** Reject a malformed success reply before using the recorded event position. */
async function savedDomains(response: Response)
{
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return egressDomainsStateSchema.parse(await response.json());
}

/** Refuse to open a socket if either organisation or silo cannot be verified. */
async function checkBinding(permissions: GroupOptions)
{
  const auth = testAuthConfig();
  const missing = { auth, permissions, readOnly: false, port: 0 };
  await rejects(startAdminApi(missing), /organisation/);
  const other = { ...permissions, silo: 'another' };
  const mismatch = { ...missing, auth: config, permissions: other };
  await rejects(startAdminApi(mismatch), /matching silo/);
}

/** Leave the authorisation projection behind and require the saved role to take precedence. */
async function demoteAdministrator(permissions: GroupOptions)
{
  const change = 'member.role_changed';
  const data = {
    memberId: 'alice', previousRole: administrator, newRole: ordinaryMember, changedBy: account,
  };
  const request = { silo: siloId, subject: 'member-alice', type: change, data };
  await appendEvent(permissions.store, request);
}

/** Keep recovery, browser checks and retries independent of Web Server and its sockets. */
async function replayAcrossListeners()
{
  const { permissions } = await services();
  await checkBinding(permissions);
  const first = await listen(permissions);
  const second = await listen(permissions);
  assert.notEqual(first, second);
  const missing = await fetch(first + domainPath);
  assert.equal(missing.status, 401);
  const foreign = await write(first, 'https://other.example.test');
  assert.equal(foreign.status, 403);
  const restored = await listen(permissions, true);
  const blocked = await write(restored);
  assert.equal(blocked.status, 503);

  const saved = await savedDomains(await write(first));
  assert.deepEqual(saved.domains, ['example.com']);
  assert.isAbove(saved.sequence, 0);
  const replay = await savedDomains(await write(second));
  assert.deepEqual(replay, saved);
  const request = { headers: signedIn };
  const read = await fetch(restored + domainPath, request);
  assert.deepEqual(await savedDomains(read), saved);

  await demoteAdministrator(permissions);
  const stale = await fetch(second + domainPath, request);
  assert.equal(stale.status, 403);
  const refused = await write(first);
  assert.equal(refused.status, 403);

  for (const route of ['/auth/login', '/ws', '/dispatch/mcp/', '/budgets'])
  {
    const absent = await fetch(second + route, request);
    assert.equal(absent.status, 404);
  }
}

it('shares saved settings across replicas without serving other routes',
  replayAcrossListeners, fixtureDeadlineMs);

/** Require a separate process to resolve the signed caller through the rebuilt member table. */
async function serveProjectedMember()
{
  const { permissions, env, reader } = await services();
  const logger = createLogger('admin-test');
  const projection = new ProjectionRunner(permissions.db, reader, logger);
  await projection.initialise(members);
  await projection.run(members);
  const auth = loadAuthConfig(env);
  const cookie = sessionCookie(auth);
  const headers = { ...cookie, origin, 'content-type': 'application/json' };
  const change = { commandId: 'save', expectedSequence: 0, domains: ['example.org'] };
  const request = { method: 'POST', headers, body: JSON.stringify(change) };
  const writer = await launchAdmin(env);
  const response = await fetch(writer.url + domainPath, request);
  const saved = await savedDomains(response);
  assert.deepEqual(saved.domains, change.domains);
  await writer.stop();

  const restore = { ...env, PILOT_RESTORE_READ_ONLY: 'true' };
  const restored = await launchAdmin(restore);
  const denied = await fetch(restored.url + domainPath, request);
  assert.equal(denied.status, 503);
  const read = { headers: cookie };
  const recovered = await fetch(restored.url + domainPath, read);
  assert.deepEqual(await savedDomains(recovered), saved);
  await restored.stop();
}

it('starts, changes a setting and reopens read-only without Web Server',
  serveProjectedMember, fixtureDeadlineMs);

const savedDomainStream = 'egress-policy-test';
const refusal = { Refused: 'refused', Unavailable: 'unavailable' } as const;
const refusalStatus = z.enum(refusal);
const refusalBody = z.strictObject({ status: refusalStatus });

/** Pin the settings route to the supplied permission operation for this replica. */
async function checkedListener(
  permissions: GroupOptions, check: CheckWebsitePermission, readOnly = false,
)
{
  const settings = { auth: config, permissions, readOnly, port: 0 };
  const listener = await startCheckedAdminApi(settings, check);
  const close = listener.close.bind(listener);
  onTestFinished(close);
  return listener.url;
}

/** Do not return any part of the private request or service failure to the browser. */
async function expectRefusal(reply: Response, status: number)
{
  assert.equal(reply.status, status);
  assert.equal(reply.headers.get('cache-control'), 'no-store');
  const expected = status === 403 ? refusal.Refused : refusal.Unavailable;
  const body = refusalBody.parse(await reply.json());
  assert.equal(body.status, expected);
}

/** Separate a refused administrator from an unavailable Gateway. Neither can save a change. */
async function blockedWebsiteChanges()
{
  const { permissions } = await services();
  const { store } = permissions;
  const observed: WebsitePermissionRequest[] = [];

  function refuse(request: WebsitePermissionRequest): Promise<WebsitePermissionReply>
  {
    observed.push(request);
    const refusal = { request, allowed: false } as const;
    return Promise.resolve(refusal);
  }

  function unavailable(): never
  {
    throw new Error('Private service diagnostics');
  }

  const denied = await checkedListener(permissions, refuse);
  const offline = await checkedListener(permissions, unavailable);
  const recovering = await checkedListener(permissions, refuse, true);
  const unauthenticated = await fetch(denied + domainPath, { method: 'POST' });
  assert.equal(unauthenticated.status, 401);
  const foreign = await write(denied, 'https://other.example.test');
  assert.equal(foreign.status, 403);
  const blocked = await write(recovering);
  assert.equal(blocked.status, 503);
  assert.isEmpty(observed);

  await expectRefusal(await write(denied), 403);
  await expectRefusal(await write(offline), 503);
  assert.equal(await store.head(savedDomainStream), 0);
  assert.lengthOf(observed, 1);
  const [request] = observed;
  if (!request)
    throw new Error('Gateway received no website permission request');
  const fields = ['silo', 'memberId', 'operation', 'nonce', 'changeDigest'];
  assert.sameMembers(Reflect.ownKeys(request), fields);
  assert.equal(request.silo, siloId);
  assert.equal(request.memberId, 'alice');
  assert.equal(request.operation, saveWebsites);
  assert.match(request.changeDigest, /^[a-f0-9]{64}$/u);
}

it('refuses a website change when Gateway denies or cannot confirm the request',
  blockedWebsiteChanges, fixtureDeadlineMs);

/** Recheck the same command on a second replica and reject a response from the original attempt. */
async function checkedReplay()
{
  const { permissions, reader } = await services();
  const { store, binding } = permissions;
  const gateway = testWebsitePermission(reader, binding);
  const decisions: WebsitePermissionReply[] = [];

  async function observe(request: WebsitePermissionRequest, signal: AbortSignal)
  {
    const answer = await gateway(request, signal);
    decisions.push(answer);
    return answer;
  }

  const first = await checkedListener(permissions, observe);
  const saved = await savedDomains(await write(first));
  const second = await checkedListener(permissions, testWebsitePermission(reader, binding));
  const replay = await savedDomains(await write(second));
  assert.deepEqual(replay, saved);
  assert.equal(await store.head(savedDomainStream), saved.sequence);
  const [original] = decisions;
  if (!original?.allowed)
    throw new Error('Missing permission for the first change');

  const signal = new AbortController().signal;
  const foreign = { ...original.request, silo: 'other' };
  await rejects(gateway(foreign, signal), /Wrong silo/);
  const stranger = { ...original.request, memberId: 'unknown-member' };
  const denied = await gateway(stranger, signal);
  assert.isFalse(denied.allowed);

  const oldAnswer = original;
  function repeat()
  {
    return Promise.resolve(oldAnswer);
  }

  const stale = await checkedListener(permissions, repeat);
  await expectRefusal(await write(stale), 503);
  assert.equal(await store.head(savedDomainStream), saved.sequence);

  await demoteAdministrator(permissions);
  const revoked = await gateway(original.request, signal);
  assert.isFalse(revoked.allowed);
  await expectRefusal(await write(second), 403);
  assert.equal(await store.head(savedDomainStream), saved.sequence);
}

it('checks website replay on a second replica and rejects an earlier answer or demotion',
  checkedReplay, fixtureDeadlineMs);

/** A saved demotion followed by reinstatement must invalidate the in-flight check. */
async function changedPermission()
{
  const { permissions, reader } = await services();
  const { store, binding } = permissions;
  const gateway = testWebsitePermission(reader, binding);

  async function reappoint(request: WebsitePermissionRequest, signal: AbortSignal)
  {
    const approval = await gateway(request, signal);
    if (!approval.allowed)
      throw new Error('Expected the administrator to be authorised before the demotion');
    await demoteAdministrator(permissions);
    const change = 'member.role_changed';
    const data = {
      memberId: 'alice', previousRole: ordinaryMember, newRole: administrator, changedBy: account,
    };
    const restored = { silo: siloId, subject: 'member-alice', type: change, data };
    await appendEvent(store, restored);
    return approval;
  }

  const listener = await checkedListener(permissions, reappoint);
  await expectRefusal(await write(listener), 403);
  assert.equal(await store.head(savedDomainStream), 0);
}

it('refuses a website change after demotion and reinstatement during approval',
  changedPermission, fixtureDeadlineMs);

/** A stale position or an unresponsive Gateway must leave the policy untouched. */
async function staleWebsiteAnswer()
{
  const { permissions, reader } = await services();
  const { store, binding } = permissions;
  const gateway = testWebsitePermission(reader, binding);
  const observed: AbortSignal[] = [];

  for (const changedStream of ['member-alice', 'ownership-test'])
  {
    function changePosition([subject, sequence]: [string, number]): [string, number]
    {
      if (subject === changedStream)
        return [subject, sequence + 1];
      return [subject, sequence];
    }

    async function stalePositions(request: WebsitePermissionRequest, signal: AbortSignal)
    {
      const answer = await gateway(request, signal);
      if (!answer.allowed)
        throw new Error('Expected a current membership before the stale reply');
      const positions = answer.positions.map(changePosition);
      return { ...answer, positions };
    }

    const behind = await checkedListener(permissions, stalePositions);
    await expectRefusal(await write(behind), 403);
  }

  function silent(_request: WebsitePermissionRequest, signal: AbortSignal)
  {
    observed.push(signal);
    const pending = Promise.withResolvers<WebsitePermissionReply>();

    function cancel()
    {
      pending.reject(new Error('The caller cancelled the check'));
    }

    signal.addEventListener('abort', cancel, { once: true });
    return pending.promise;
  }

  const waiting = await checkedListener(permissions, silent);
  await expectRefusal(await write(waiting), 503);
  assert.lengthOf(observed, 1);
  assert.isTrue(observed[0]?.aborted);
  assert.equal(await store.head(savedDomainStream), 0);
}

it('checks both authority positions and cancels an unanswered website request at the deadline',
  staleWebsiteAnswer, fixtureDeadlineMs);

/** Open the checked Admin API using only its own Gateway client identity. */
async function websiteAdmin(permissions: GroupOptions, gateway: WebsiteConnection)
{
  const settings = { auth: config, permissions, readOnly: false, port: 0 };
  const listener = await startWebsiteAdminApi(settings, gateway);
  const close = listener.close.bind(listener);
  onTestFinished(close);
  return listener.url;
}

/** Both private peers must still be reachable when a caller confirms a previous change. */
async function authenticatedWebsiteChange()
{
  const { permissions, reader } = await services();
  const { store, binding } = permissions;
  const peers = await testWebsiteServices(reader, binding);
  const first = await websiteAdmin(permissions, peers.admin);
  const second = await websiteAdmin(permissions, peers.admin);
  const saved = await savedDomains(await write(first));
  assert.deepEqual(saved.domains, ['example.com']);
  const replay = await savedDomains(await write(second));
  assert.deepEqual(replay, saved);

  await peers.approver.close();
  await expectRefusal(await write(second), 503);
  await peers.gateway.close();
  await expectRefusal(await write(first), 503);
  assert.equal(await store.head(savedDomainStream), saved.sequence);
}

it('saves through two authenticated website connections and refuses replay if either closes',
  authenticatedWebsiteChange, fixtureDeadlineMs);

/** Resolve only the private Services in this installation when checking a website update. */
async function checkInstalledWebsites()
{
  const { permissions, reader } = await services();
  const { store, binding } = permissions;
  const namespace = 'admin-7';
  const peers = await testWebsiteServices(reader, binding, namespace);
  const invalid = { ...peers.admin, port: 0 };
  await rejects(websiteAdmin(permissions, invalid));
  const first = await websiteAdmin(permissions, peers.admin);
  const queries = localService();
  const saved = await savedDomains(await write(first));
  const servicesUsed = ['agent-gateway.admin-7.svc', 'approver.admin-7.svc'];
  assert.deepEqual(queries, servicesUsed);
  assert.equal(await store.head(savedDomainStream), saved.sequence);
}

it('checks a website update using only the two private Service names',
  checkInstalledWebsites, fixtureDeadlineMs);

/** A stalled approval must stop at the original write deadline and release both HTTPS sockets. */
async function cancelledWebsiteRequest()
{
  const { permissions } = await services();
  const disconnected = Promise.withResolvers<void>();
  let requests = 0;

  function stall(_input: WebsitePermissionRequest, signal: AbortSignal)
  {
    requests++;
    const waiting = Promise.withResolvers<WebsitePermissionReply>();

    function cancel()
    {
      disconnected.resolve();
      waiting.reject(new Error('Lost the Gateway connection'));
    }

    signal.addEventListener('abort', cancel, { once: true });
    return waiting.promise;
  }

  const peers = await websiteChannels(siloId, stall);
  const listener = await checkedListener(permissions, peers.check);
  await expectRefusal(await write(listener), 503);
  await disconnected.promise;
  assert.equal(requests, 1);
  assert.equal(await permissions.store.head(savedDomainStream), 0);
}

it('aborts both website HTTPS connections when the original write check expires',
  cancelledWebsiteRequest, fixtureDeadlineMs);

/** Require the broker's refusal for the exact website stream, independently of the write code. */
async function verifyDeniedPublish(
  connection: Parameters<typeof createEventStore>[0], subject: string,
)
{
  const statuses = connection.status();
  const failure = 'error';

  async function rejected()
  {
    for await (const status of statuses)
    {
      if (status.type === failure)
        throw status.error;
    }
    throw new Error('The projection connection ended before refusing the publish');
  }

  const refusal = rejected();
  const name = 'PermissionViolationError';
  const denied = { name, operation: publish, subject };
  connection.publish(subject, '{}');
  await rejects(refusal, denied);
}

/** Closing the projection connection must never allow a retry through the Admin writer. */
async function independentWebsiteReader()
{
  const { permissions, approvalReader } = await services();
  const { store, binding } = permissions;
  const { reader, connection } = await approvalReader();
  await verifyDeniedPublish(connection, wireSubject(savedDomainStream));
  assert.equal(await reader.head(savedDomainStream), 0);
  const peers = await testWebsiteServices(reader, binding);
  const admin = await websiteAdmin(permissions, peers.admin);
  const saved = await savedDomains(await write(admin));
  assert.equal(await reader.head(savedDomainStream), saved.sequence);
  await connection.close();
  await expectRefusal(await write(admin), 503);
  assert.equal(await store.head(savedDomainStream), saved.sequence);
  const replacement = await approvalReader();
  const current = await testWebsiteServices(replacement.reader, binding);
  const confirmed = await websiteAdmin(permissions, current.admin);
  const replay = await savedDomains(await write(confirmed));
  assert.deepEqual(replay, saved);
  assert.equal(await store.head(savedDomainStream), saved.sequence);
}

it('uses an independent projection connection that cannot publish website changes',
  independentWebsiteReader, fixtureDeadlineMs);

/** The saved demotion must stop a new decision even before OpenFGA applies the change. */
async function refuseStaleAssignment()
{
  const { permissions, reader } = await services();
  const peers = await testWebsiteServices(reader, permissions.binding);
  const check = configuredWebsiteClient(peers.admin, WebsiteService.Gateway);
  const reference: WebsitePermissionRequest = {
    memberId: 'alice', silo: siloId, operation: saveWebsites,
    nonce: 'f7105fa9-6420-4313-bc56-d6c3c4b2621a', changeDigest: 'c'.repeat(64),
  };
  const signal = new AbortController().signal;
  const allowed = await check(reference, signal);
  assert.isTrue(allowed.allowed);
  await demoteAdministrator(permissions);
  const next = { ...reference, nonce: '433cf920-f4e7-408e-8088-540d0cce0831' };
  const denied = await check(next, signal);
  assert.isFalse(denied.allowed);
  assert.equal(await permissions.store.head(savedDomainStream), 0);
}

it('reads the saved demotion over HTTPS even while the permission projection lags',
  refuseStaleAssignment, fixtureDeadlineMs);
