/** @file Check how an administrator registers a hosted tool and recovers its saved receipt. */

import assert from 'node:assert/strict';
import Fastify, { type FastifyInstance } from 'fastify';
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { mcpServerRegisteredDataSchema } from '@opencrane/events-tools-registration/server';
import { parseEventByType } from '@opencrane/events/parse';
import { hostedRegistrationChange } from '@opencrane/tools-catalogue/hosted-registration';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { emptyToolPolicy } from '@opencrane/projections/tool-policy';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { discoveryStatus } from '@opencrane/tools-catalogue/registration';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { registerIntegrationRoutes } from '../../../../src/integrations/routes.ts';
import { installWorker } from '../../../../../../infra/dev-stack/test/installation.ts';
import { AccessRole, ActorId } from '../../../conversations/examples.ts';

const hostedTool = 'hosted';
const registeredEvent = 'mcp.server_registered';
const humanActor = 'human';
const scannerOutage = 'scanner_unavailable';
const appliedReceipt = 'applied';
const registerTool = 'register';
const unseenReceipt = 'unknown';
const awaitingDiscovery = 'checking';
const receiptDelayMs = 2_100;

const config = { ...testAuthConfig(), expectedOrgId: 'org-acme' };
/** A server without credentials cannot claim a lasting startup credential. */
const lastingStartup = 'startup_lasting';
const command = { kind: hostedTool, locator: `ghcr.io/elewa/test@sha256:${'a'.repeat(64)}`,
  platform: 'linux/amd64', upstream: { host: 'api.github.com', port: 443 },
  commandId: 'register-image' };
let fga: Awaited<ReturnType<typeof openfga>>;
let nats: Awaited<ReturnType<typeof natsFixture>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let auth: ReturnType<typeof memberAuthorisation>;
let app: FastifyInstance;

/** Share one isolated authorisation service while keeping each test’s rules separate. */
async function startFga()
{
  fga = await openfga();
}

/** Release the authorisation service after the last registration check. */
async function closeFga()
{
  await fga.close();
}
beforeAll(startFga, 120_000);
afterAll(closeFga);

/** Give the member a recorded role and apply it before issuing requests. */
async function member(memberId: string, role: typeof AccessRole.Admin | typeof AccessRole.Member)
{
  const data = { memberId, role, email: `${memberId}@example.test`,
    displayName: memberId, invitationId: `invite-${memberId}` };
  const event = envelope('test', `member-${memberId}`, 'member.joined', data, memberId);
  assert.equal((await nats.store.append({ event, expectedSequence: 0 })).status, 'appended');
  await auth.handler.handle(event, pgDb(dbs.queue));
}

/** Start the registration routes with two administrators and a regular member. */
async function setup()
{
  nats = await natsFixture();
  dbs = await databases();
  auth = memberAuthorisation(await createStore(fga.apiUrl, 'test'));
  await member(ActorId.Alice, AccessRole.Admin);
  await member('amina', AccessRole.Admin);
  await member(ActorId.Bob, AccessRole.Member);

  /** Treat each test session subject as its member identifier. */
  function memberId(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub);
  }

  /** Start without a previously saved catalogue. */
  function rows()
  {
    return Promise.resolve([]);
  }

  /** Return no existing permission to call a tool. */
  function tools()
  {
    return Promise.resolve(emptyToolPolicy());
  }
  app = Fastify();
  const options = { silo: 'test', store: nats.store, binding: auth.binding,
    feed: { memberId }, catalogue: { rows, tools } };
  registerIntegrationRoutes(app, config, options);
}

/** Release the routes and stores and restore any interrupted operations. */
async function cleanup()
{
  vi.restoreAllMocks();
  await app.close();
  await nats.close();
  await dbs.close();
}
beforeEach(setup);
afterEach(cleanup);

/** Issue the selected member a session for the requested origin. */
function headers(sub: string = ActorId.Alice, origin = new URL(config.redirectUri).origin)
{
  const now = Math.floor(Date.now() / 1000);
  const session = { sub, orgId: 'org-acme', roles: ['owner'], authTime: now, exp: now + 60 };
  return { origin, cookie: `${config.cookieName}=${encodeSession(config, session)}` };
}

/** Submit the hosted installation settings under the selected session. */
async function register(payload: typeof command = command, sub: string = ActorId.Alice, origin?: string)
{
  return app.inject({ method: 'POST', url: '/api/org/integrations',
    headers: headers(sub, origin), payload });
}

/** Ask the API for one registration receipt as the selected member. */
async function status(commandId: string, sub: string = ActorId.Alice)
{
  return app.inject({ method: 'GET', url: `/api/org/integrations/changes/${commandId}`,
    headers: headers(sub) });
}

/** Read saved registration events independently of the HTTP response. */
async function registrations()
{
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream('mcp-*')) rows.push(row);
  return rows;
}

/** Keep the first receipt across retries and later scanner errors. */
async function savesAndRecovers()
{
  const response = await register();
  assert.equal(response.statusCode, 202);
  const receipt = response.json<{ serverId: string; changeRef: string }>();
  assert.equal(receipt.changeRef, `chg_${command.commandId}`);
  const saved = await registrations();
  assert.equal(saved.length, 1);
  const eventCheck = expect(saved[0]?.event);
  eventCheck.toMatchObject({ type: registeredEvent,
    subject: `mcp-${receipt.serverId}`, silo: 'test', commandId: command.commandId,
    principal: { kind: humanActor, id: ActorId.Alice },
    data: { serverId: receipt.serverId, locator: command.locator, kind: hostedTool,
      installation: { attemptId: 1, platform: command.platform, upstream: command.upstream } } });
  const duplicate = await register();
  assert.equal(duplicate.statusCode, 202);
  const jsonCheck = expect(duplicate.json());
  jsonCheck.toEqual(receipt);
  assert.equal((await registrations()).length, 1);
  const changed = await register({ ...command, platform: 'linux/arm64' });
  assert.equal(changed.statusCode, 409);
  assert.equal((await register(command, 'amina')).statusCode, 409);
  const rejection = envelope('test', `mcp-${receipt.serverId}`, 'mcp.server_rejected',
    { serverId: receipt.serverId, reason: scannerOutage }, 'later-result');
  const append = { event: rejection, expectedSequence: saved[0]!.sequence };
  assert.equal((await nats.store.append(append)).status, 'appended');
  const recovered = await status(command.commandId);
  assert.equal(recovered.statusCode, 200);
  const recoveredReceipt = expect(recovered.json());
  recoveredReceipt.toMatchObject({ ...receipt, status: appliedReceipt,
    operation: registerTool, sequence: saved[0]?.sequence });
  const absent = await status('never-seen');
  const responseCheck = expect(absent.json());
  responseCheck.toMatchObject({ status: unseenReceipt });
  assert.equal((await registrations()).length, 2);
}
it('saves attempt one and recovers the original operation after a lost reply', savesAndRecovers);

/** Retry the same registration after losing the acknowledgement. */
async function recoversLostAppendReply()
{
  const append = nats.store.append.bind(nats.store);

  /** Save the event before simulating a lost response. */
  async function loseReply(input: Parameters<typeof append>[0]): ReturnType<typeof append>
  {
    await append(input);
    throw new Error('Reply lost after append');
  }
  const appends = vi.spyOn(nats.store, 'append');
  appends.mockImplementationOnce(loseReply);
  assert.equal((await register()).statusCode, 503);
  const receipt = await status(command.commandId);
  const recovered = receipt.json<{ serverId: string }>();
  const retried = await register();
  assert.equal(retried.statusCode, 202);
  const jsonCheck = expect(retried.json());
  jsonCheck.toMatchObject({ serverId: recovered.serverId });
  assert.equal((await registrations()).length, 1);
}
it('recovers a saved append when its acknowledgement is lost', recoversLostAppendReply);

/** Allow receipt reads to finish after the write deadline. */
async function readsAppliedReceiptAfterTwoSeconds()
{
  assert.equal((await register()).statusCode, 202);
  const applied = auth.applied.bind(auth);

  /** Delay the saved response while leaving the actual authorisation check intact. */
  async function delayedApplied(eventId: string)
  {
    await delay(receiptDelayMs);
    return applied(eventId);
  }
  const receiptRead = vi.spyOn(auth, 'applied');
  receiptRead.mockImplementation(delayedApplied);
  const response = await status(command.commandId);
  const receiptReadCheck = expect(receiptRead);
  receiptReadCheck.toHaveBeenCalled();
  assert.equal(response.statusCode, 200);
  const jsonCheck = expect(response.json());
  jsonCheck.toMatchObject({ status: appliedReceipt, operation: registerTool });
}
it('reads an applied registration after a slow access receipt', readsAppliedReceiptAfterTwoSeconds);

/** Keep receipts private after a role or installation changes. */
async function refusesUnauthorisedStatusReads()
{
  assert.equal((await register()).statusCode, 202);
  assert.equal((await status(command.commandId, ActorId.Bob)).statusCode, 403);
  const wrongSiloSession = { sub: ActorId.Alice, orgId: 'another-org', roles: ['owner'],
    authTime: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 60 };
  const cookie = `${config.cookieName}=${encodeSession(config, wrongSiloSession)}`;
  const wrongSilo = await app.inject({ method: 'GET',
    url: `/api/org/integrations/changes/${command.commandId}`, headers: { cookie } });
  assert.equal(wrongSilo.statusCode, 403);
  const demotion = envelope('test', 'member-alice', 'member.role_changed',
    { memberId: ActorId.Alice, previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: 'amina' },
    'demote-before-read');
  const expectedSequence = await nats.store.head('member-alice');
  assert.equal((await nats.store.append({ event: demotion, expectedSequence })).status, 'appended');
  assert.equal((await status(command.commandId)).statusCode, 403);
}
it('refuses member, wrong silo and demoted admin status reads', refusesUnauthorisedStatusReads);

/** Refuse registration until the latest change in role is applied. */
async function refusesUnappliedRole()
{
  const fields = { memberId: ActorId.Alice, previousRole: AccessRole.Admin, newRole: AccessRole.Admin,
    changedBy: 'amina' };
  const event = envelope('test', 'member-alice', 'member.role_changed', fields, 'unapplied');
  const expectedSequence = await nats.store.head('member-alice');
  assert.equal((await nats.store.append({ event, expectedSequence })).status, 'appended');
  assert.equal((await register()).statusCode, 503);
  assert.equal((await registrations()).length, 0);
}
it('waits for the current admin facts to be applied to IAM', refusesUnappliedRole);

const invalid = [
  { locator: 'ghcr.io/elewa/test:latest' },
  { locator: command.locator.replace('@', ':latest@') },
  { locator: command.locator.replace('sha256', 'sha512') },
  { locator: command.locator.slice(0, -1) },
  { platform: 'linux/riscv64' },
  { upstream: { host: 'metadata.internal', port: 443 } },
  { upstream: { host: '127.0.0.1', port: 443 } },
  { extra: true },
  { commandId: 'bad.command' },
  { commandId: 'c'.repeat(201) },
  { locator: `ghcr.io/${'a'.repeat(1969)}@sha256:${'a'.repeat(64)}` },
];

/** Reject malformed installation data without appending a registration. */
async function rejectsInvalidInput(patch: typeof invalid[number])
{
  assert.equal((await register({ ...command, ...patch })).statusCode, 400);
  assert.equal((await registrations()).length, 0);
}
it.each(invalid)('refuses invalid input %j without appending', rejectsInvalidInput);

/** Reject invalid identifiers at both the HTTP and catalogue boundaries. */
async function refusesInvalidStatusCommandIds()
{
  assert.equal((await status('bad.command')).statusCode, 400);
  const overlong = 'c'.repeat(201);
  await assert.rejects(hostedRegistrationChange(nats.store, 'test', overlong));
}
it('refuses invalid status command ids', refusesInvalidStatusCommandIds);

/** Require a first installation attempt when registering a server. */
function refusesOtherInstallationAttempts()
{
  const installation = { attemptId: 2, platform: command.platform, upstream: command.upstream };
  const registration = { serverId: 'test-server', registeredBy: ActorId.Alice, kind: hostedTool,
    locator: command.locator, installation };
  const checked = mcpServerRegisteredDataSchema.safeParse(registration);
  const valid = expect(checked.success);
  valid.toBe(false);
}
it('refuses a hosted installation attempt other than one', refusesOtherInstallationAttempts);

/** Require an administrator and an allowed request origin. */
async function refusesAccess()
{
  assert.equal((await register(command, ActorId.Bob)).statusCode, 403);
  assert.equal((await register(command, ActorId.Alice, 'https://wrong.example')).statusCode, 403);
  const event = envelope('test', 'member-alice', 'member.role_changed',
    { memberId: ActorId.Alice, previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: 'amina' },
    'demote');
  const expectedSequence = await nats.store.head('member-alice');
  assert.equal((await nats.store.append({ event, expectedSequence })).status, 'appended');
  assert.equal((await register()).statusCode, 403);
  assert.equal((await registrations()).length, 0);
}
it('refuses members, wrong Origin and a demotion ahead of IAM', refusesAccess);

/** Hold the installation for discovery before calling a tool. */
async function waitsWithoutDiscovery()
{
  const response = await register();
  assert.equal(response.statusCode, 202);
  const { serverId } = response.json<{ serverId: string }>();
  const workerApp = Fastify();
  const resolve = vi.fn();
  const worker = installWorker(workerApp, nats.store, 'test', { resolve });
  try {
    await worker.discover(serverId);
    await worker.discover(serverId);
    const discoveryStatusCheck = expect(await discoveryStatus(nats.store, 'test', serverId));
    discoveryStatusCheck.toMatchObject({
      state: awaitingDiscovery, changeRef: `chg_${command.commandId}` });
    assert.equal((await history(nats.store, `mcp-${serverId}`, 'test')).length, 1);
    const resolveCheck = expect(resolve);
    resolveCheck.not.toHaveBeenCalled();
    const saved = (await registrations())[0]!.event;
    assert.equal(parseEventByType({ ...saved, subject: 'mcp-other' }).success, false);
    const data = mcpServerRegisteredDataSchema.parse(saved.data);
    const withCredentials = {
      ...data,
      credentialContract: { credentialMode: lastingStartup },
    };
    const checked = mcpServerRegisteredDataSchema.safeParse(withCredentials);
    const valid = expect(checked.success);
    valid.toBe(false);
  } finally {
    await workerApp.close();
  }
}
it('keeps new credential-free hosted registrations checking without network or rejection',
  waitsWithoutDiscovery);

/** Rebuild the installation view from the saved registration. */
async function replaysRegistration()
{
  assert.equal((await register()).statusCode, 202);
  const db = pgDb(dbs.queue);
  const logger = createLogger('hosted-registration-test', { level: 'silent' });
  const runner = new ProjectionRunner(db, nats.reader, logger);
  await runner.initialise(mcpCatalogue);
  await runner.run(mcpCatalogue);
  const before = await db.query('SELECT * FROM mcp_catalogue');
  assert.equal(before.rows.length, 1);
  const responseCheck = expect(before.rows[0]);
  responseCheck.toMatchObject({ lifecycle: 'registered', source_kind: hostedTool });
  const position = await nats.store.head();
  const env = { ...process.env, ...nats.env('projection'),
    DATABASE_URL: String(dbs.queue.options.connectionString) };
  const exec = promisify(execFile);
  const result = await exec('npm', ['run', 'replay', '--', 'mcp-catalogue', '--verify'], { env });
  const stdoutCheck = expect(result.stdout);
  stdoutCheck.toContain('rebuilt state matched the live projection');
  const responseCheckAgain = expect((await db.query('SELECT * FROM mcp_catalogue')).rows);
  responseCheckAgain.toEqual(before.rows);
  assert.equal(await nats.store.head(), position);
}
it('replays registration through the catalogue and ops without appending', replaysRegistration);
