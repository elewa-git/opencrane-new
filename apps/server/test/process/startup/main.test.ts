/** @file Start Server in Node to check membership, ownership failures, TLS and log redaction. */

import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';

import { loadAuthConfig } from '@opencrane/auth/config';
import { encodeSession } from '@opencrane/auth-sessions';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { invitationJoinReceiptSchema } from '@opencrane/protocol-people-members';

import { AccessRole, ActorId } from '../../conversations/examples.ts';
import { MemberRecord, MemberReply } from '../../people/wire/membership.ts';
import {
  startServer, TEST_OIDC_ENV, parseJsonLines, loggedUrls, sendRaw,
} from '../../support/process/process.ts';
import type { RunningServer } from '../../support/process/process.types.ts';

const processTimeoutMs = 40_000;
const logPollMs = 50;
const maxLogPolls = 60;
const sessionSeconds = 60;
const millisecondsPerSecond = 1_000;
const silo = 'acme';
const organisation = 'org-acme';
const aliceEmail = 'alice@example.test';
const invitationId = 'invite-process';
const sequence = z.int();
const joinedReceipt = z.strictObject({
  ...invitationJoinReceiptSchema.shape, sequence: sequence.positive(),
});

const optionalText = z.optional(z.string());
const logFields = z.object({ msg: optionalText, request_id: optionalText });
// Keep extra fields so the redaction checks can detect an unexpected request identifier.
const logEntry = logFields.catchall(z.json());
const healthy = 'ok';
const shutdownMessage = 'server shutdown started';
const ownershipSeedLogName = 'ownership.seed';
const ownershipSeedFailure = 'Ownership seed unavailable';
const healthReply = z.strictObject({ status: z.literal(healthy) });

type LogEntry = z.output<typeof logEntry>;
type Store = Awaited<ReturnType<typeof natsFixture>>['store'];
let server: RunningServer | undefined;

/** Include entries without a message when counting complete lines. */
function messageOf(entry: LogEntry)
{
  return entry.msg;
}

/** Find a request identifier under the current log field name. */
function hasRequestId(entry: LogEntry)
{
  return typeof entry.request_id === 'string';
}

/** Flag the old field name even when its value is malformed. */
function hasLegacyRequestId(entry: LogEntry)
{
  return 'reqId' in entry;
}

/** A validator that drops extra fields would make the legacy name invisible. */
function keepsUnexpectedLogFields()
{
  const stdout = '{"request_id":"expected","reqId":"unexpected"}';
  const lines = parseJsonLines(stdout, logEntry);
  assert.equal(lines.some(hasRequestId), true);
  assert.equal(lines.some(hasLegacyRequestId), true);
}

it('keeps both request id spellings visible to the log checks', keepsUnexpectedLogFields);

/** Keep only the requested log records and use the values produced by the validator. */
function readsCheckedLines()
{
  const timestamp = z.coerce.number<string | number>();
  const signal = z.object({
    msg: z.literal(shutdownMessage),
    signalReceivedAtMs: timestamp.int(),
  });
  const stdout = [
    '{"msg":"unrelated"}',
    '{"msg":"server shutdown started","signalReceivedAtMs":"123","private":"omit"}',
    '{"msg":"server shutdown started","signalReceivedAtMs":"invalid"}',
    'not json',
    '{"msg":"server shutdown started","signalReceivedAtMs":456}',
    '{"msg":"server shutdown',
  ].join('\n');
  const records = parseJsonLines(stdout, signal);
  assert.deepEqual(records, [
    { msg: 'server shutdown started', signalReceivedAtMs: 123 },
    { msg: 'server shutdown started', signalReceivedAtMs: 456 },
  ]);
}

it('keeps checked log lines in order and skips incomplete output', readsCheckedLines);

/** Start with an active administrator who can invite Alice. */
async function appendInviter(store: Store)
{
  const invited = event('inviter-invite', 'member-inviter', MemberRecord.Invited);
  const admin = { invitationId: 'inviter-invite', role: AccessRole.Admin };
  const invitation = { ...invited, silo, data: { ...invited.data, ...admin } };
  await store.append({ expectedSequence: 0, event: invitation });
  const joined = event('inviter-join', 'member-inviter', MemberRecord.Joined);
  const active = { ...joined, silo, data: { ...joined.data, ...admin } };
  await store.append({ expectedSequence: 1, event: active });
}

/** Tie the invitation to the issuer and subject on the browser session. */
async function inviteAlice(store: Store, issuer: string)
{
  const invited = event(invitationId, 'member-alice', MemberRecord.Invited);
  const expiry = new Date(Date.now() + sessionSeconds * millisecondsPerSecond);
  const data = {
    ...invited.data, invitationId, invitedBy: 'inviter', email: aliceEmail,
    invitedIdentity: { issuer, sub: ActorId.Alice }, expiresAt: expiry.toISOString(),
  };
  const invitation = { ...invited, silo, data };
  await store.append({ expectedSequence: 0, event: invitation });
}

/** Submit the invitation from the same origin as the authenticated browser. */
function joinRequest(config: ReturnType<typeof loadAuthConfig>)
{
  const authTime = Math.floor(Date.now() / millisecondsPerSecond);
  const session = {
    sub: ActorId.Alice, orgId: organisation, roles: [], email: aliceEmail, emailVerified: true,
    authTime, exp: authTime + sessionSeconds,
  };
  const cookie = encodeSession(config, session);
  const headers = {
    'content-type': 'application/json', origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${cookie}`,
  };
  const command = {
    memberId: ActorId.Alice, invitationId, commandId: 'join-process', displayName: 'Alice',
  };
  return { method: 'POST', headers, body: JSON.stringify(command) };
}

/** Stop the child process before releasing services that it uses. */
async function closeServer()
{
  await server?.stop();
  server = undefined;
}

/** Verify the reply and the position of the member event on a real stream. */
async function acceptsInvitation()
{
  const nats = await natsFixture();
  try {
    const env = { ...TEST_OIDC_ENV, OIDC_EXPECTED_ORG_ID: organisation, ...nats.env(), SILO_ID: silo };
    server = await startServer(env);
    await appendInviter(nats.store);
    await inviteAlice(nats.store, env.OIDC_ISSUER_URL);
    const config = loadAuthConfig(env);
    const request = joinRequest(config);
    const response = await fetch(`http://127.0.0.1:${server.port}/members/join`, request);
    const body = joinedReceipt.parse(await response.json());
    assert.equal(response.status, 200);
    assert.deepEqual(body, { status: MemberReply.Joined, memberId: ActorId.Alice, sequence: 4 });
    assert.equal(await nats.store.head(), 4);
  } finally {
    await closeServer();
    await nats.close();
  }
}

/** Keep a wrong-silo migration failure in the operator log and out of the health reply. */
async function keepsOwnershipFailurePrivate()
{
  const nats = await natsFixture();
  try
  {
    const foreign = event('foreign-owner', 'member-foreign', MemberRecord.Joined);
    const command = { event: foreign, expectedSequence: 0 };
    const saved = await nats.store.append(command);
    assert.equal(saved.status, 'appended');
    const env = { ...TEST_OIDC_ENV, OIDC_EXPECTED_ORG_ID: organisation, ...nats.env(), SILO_ID: silo };
    server = await startServer(env);
    const response = await fetch(`http://127.0.0.1:${server.port}/healthz`);
    assert.equal(response.status, 200);
    const health = healthReply.parse(await response.json());
    assert.deepEqual(health, { status: healthy });
    const failure = z.object({
      msg: z.literal(ownershipSeedFailure),
      operation: z.literal(ownershipSeedLogName),
      err: z.object({ message: z.string() }),
    });
    const entries = parseJsonLines(server.stdout(), failure);
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.err.message, 'Migration silo mismatch');
  }
  finally
  {
    await closeServer();
    await nats.close();
  }
}

/** Refuse insecure NATS startup before taking a request. */
async function requiresTls()
{
  const env = { NATS_URL: '127.0.0.1:4222', SILO_ID: silo, OIDC_EXPECTED_ORG_ID: organisation };
  await assert.rejects(startServer(env), /NATS_CA_FILE is required/u);
}

/** Send private values through ordinary routes, refusal paths and an invalid request line. */
async function exerciseRoutes(port: number)
{
  const origin = `http://127.0.0.1:${port}`;
  const known = await fetch(origin + '/healthz?token=SECRET_MAIN_KNOWN');
  assert.equal(known.status, 200);
  const health = healthReply.parse(await known.json());
  assert.deepEqual(health, { status: healthy });
  const missing = await fetch(origin + '/nope?token=SECRET_MAIN_404&code=SECRET_MAIN_CODE');
  assert.equal(missing.status, 404);
  const ordinary = await fetch(origin + '/ws?token=SECRET_MAIN_WS');
  assert.equal(ordinary.status, 404);
  // An invalid flow cookie must be refused before the server contacts the sign-in provider.
  const callbackPath = '/auth/callback?code=SECRET_MAIN_AUTH_CODE&state=SECRET_MAIN_AUTH_STATE';
  const headers = { cookie: 'oc_auth_flow=SECRET_MAIN_FLOW_COOKIE' };
  const callback = await fetch(origin + callbackPath, { headers });
  assert.equal(callback.status, 400);
  // Send the invalid request line through a raw socket because fetch rejects the URL.
  const request = 'GET //[x?token=SECRET_MAIN_BRACKET HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n';
  const raw = await sendRaw(port, request);
  assert.match(raw, /^HTTP\/1\.1 \d{3} /u);
}

/** Wait for the last request to be logged before checking every complete line. */
async function checksRedaction()
{
  const running = await startServer();
  server = running;
  await exerciseRoutes(running.port);
  for (let tries = 0; tries < maxLogPolls; tries++) {
    const urls = loggedUrls(running.stdout());
    if (urls.includes('//[x'))
      break;
    await sleep(logPollMs);
  }
  const stdout = running.stdout();
  assert.equal(stdout.includes('SECRET_MAIN_'), false);
  const lines = parseJsonLines(stdout, logEntry);
  const messages = lines.map(messageOf);
  const fragments = stdout.split('\n');
  const nonempty = fragments.filter(Boolean);
  assert.equal(lines.length, nonempty.length);
  const urls = loggedUrls(stdout);
  for (const expected of ['/healthz', '/nope', '/auth/callback', '//[x']) {
    assert.ok(urls.includes(expected), expected);
  }
  assert.ok(messages.includes('sign-in callback refused: login flow cookie is invalid'));
  assert.ok(messages.includes('Route GET:/nope not found'));
  assert.ok(messages.includes('Route GET:/ws not found'));
  assert.equal(lines.some(hasRequestId), true);
  assert.equal(lines.some(hasLegacyRequestId), false);
}

/** Keep process cleanup paired with the cases that start Server. */
function processTests()
{
  afterEach(closeServer);
  it('keeps ownership failures out of the health reply',
    keepsOwnershipFailurePrivate, processTimeoutMs);
  it('starts the configured membership route and appends to real NATS',
    acceptsInvitation, processTimeoutMs);
  it('refuses startup when NATS is enabled without TLS credentials',
    requiresTls, processTimeoutMs);
  it('starts, serves /healthz, and never prints a secret from a request URL: known route, unknown '
    + 'route, plain GET to /ws, the sign-in callback, or a URL Node cannot parse',
    checksRedaction, processTimeoutMs);
}

describe('main.ts under the real Node runtime', processTests);
