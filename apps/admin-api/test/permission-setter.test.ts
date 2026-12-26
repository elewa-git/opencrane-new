/** @file Exercise isolated Admin listeners against one real membership and policy history. */

import { rejects } from 'node:assert/strict';

import { assert, it, onTestFinished } from 'vitest';

import { loadAuthConfig } from '@opencrane/auth/config';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
import { egressDomainsStateSchema } from '@opencrane/protocol-computers-destinations';
import type { GroupOptions } from '@opencrane/people/group-options';
import { createLogger } from '@opencrane/observability';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { startAdminApi } from '../src/permission-setter/listener.ts';
import { launchAdmin } from './process.ts';

const organisation = { expectedOrgId: 'org-acme' };
const config = testAuthConfig(organisation);
const signedIn = sessionCookie(config);
const origin = 'https://app.example.test';
const domainPath = '/api/org/egress/domains';
const administrator = 'admin';
const ordinaryMember = 'member';
const siloId = 'test';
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
  return { permissions, env, reader: nats.reader };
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
