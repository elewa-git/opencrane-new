/** @file Check session-bound plan commands and validate replies before exposing them to a member. */

import assert from 'node:assert/strict';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { EventStore } from '@opencrane/event-store/jetstream';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { AuthorityApplying } from '@opencrane/people/paying-group';
import { chatGptResultSchema } from '@opencrane/protocol-models-chatgpt';

import type { ProviderOptions } from '../../../src/providers/routes.types.ts';
import { buildServer } from '../../../src/server.ts';
import { AccessRole, ActorId, HttpMethod } from '../../conversations/examples.ts';

/** Control the member lookup before Server decides whether to sign the request. */
function membershipCheck()
{
  return vi.fn<typeof import('@opencrane/people/member-authority').readActiveMember>();
}
const readActiveMember = vi.hoisted(membershipCheck);

/** Replace only membership verification and preserve each permission failure. */
async function peopleModule(
  importOriginal: () => Promise<typeof import('@opencrane/people/member-authority')>,
)
{
  const people = await importOriginal();
  return { ...people, readActiveMember };
}
vi.mock('@opencrane/people/member-authority', peopleModule);

/** Keep the member’s wire commands independent of the service accepting them. */
const actionName = {
  Read: 'status',
  Start: 'start',
  Callback: 'callback',
  Disconnect: 'disconnect',
} as const;

/** Pin the outcomes that may reach the browser or provider callback. */
const outcome = {
  Connected: 'connected',
  Redirect: 'redirect',
  Ready: 'ready',
  Cancelled: 'cancelled',
  Failed: 'failed',
  Consent: 'needs_consent',
  Expired: 'expired',
  Unavailable: 'unavailable',
  Refused: 'refused',
} as const;
const account = 'account';
const spending = 'spending';
const failedAccount = '/account?chatgpt=failed';
const consentAccount = '/account?chatgpt=needs_consent';
const refusal = z.strictObject({ status: z.literal(outcome.Refused) });
const silo = 'acme';
const noCache = 'no-store';
const noReferrer = 'no-referrer';
const privateCallbackNonce = 'private-state';
const providerNonce = 'abc';

type Verification = NonNullable<ProviderOptions['verification']>;
type PlanSigner = NonNullable<Verification['tokens']['chatGptLink']>;

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const origin = new URL(config.redirectUri).origin;
const url = '/api/me/chatgpt';
const callback = url + '/callback?';
const session = { sub: 'oidc-alice', orgId: 'org-acme', roles: [], authTime: 1, exp: 2000000000 };
const encoded = encodeSession(config, session);
const cookie = config.cookieName + '=' + encoded;
const context = { sessionDigest: sha256HexOfJson(encoded), origin };
const headers = { origin, cookie };
const start = { action: actionName.Start, returnTo: spending };
const redirect = { status: outcome.Redirect, url: 'https://auth.openai.com/api/accounts/authorize?state=abc' };
const servers: ReturnType<typeof buildServer>[] = [];

/** Give one signed-in member an isolated provider and collect the corresponding logs. */
function fixture(readOnly = false)
{
  vi.stubEnv('LOG_LEVEL', 'info');
  const logs: string[] = [];
  const chatGptLink = vi.fn<PlanSigner>();
  chatGptLink.mockResolvedValue({ id: 'one', value: 'private-link-token', expiresAt: 1 });
  const memberId = vi.fn<ProviderOptions['feed']['memberId']>();
  memberId.mockResolvedValue(ActorId.Alice);
  const exchange = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', exchange);
  readActiveMember.mockResolvedValue(AccessRole.Member);
  const store = vi.mockObject(EventStore.prototype);
  const binding = { silo, apiUrl: 'https://iam.invalid', storeId: 'store',
    authorizationModelId: 'model' };
  /** The route must use the session and the permission check, never a direct SQL read. */
  function query(): never
  {
    throw new Error('Unexpected plan database query');
  }
  const providerVerification = vi.fn<Verification['tokens']['providerVerification']>();
  const providers: ProviderOptions = { silo, store, binding, db: { query },
    feed: { memberId }, verification: { gatewayCommandUrl: 'https://models.invalid',
      tokens: { providerVerification, chatGptLink } } };
  /** Keep the response and log checks on the same server. */
  function write(line: string)
  {
    logs.push(line);
  }
  const app = buildServer(config, { providers, readOnly, logDestination: { write } });
  servers.push(app);
  return { app, providers, chatGptLink, memberId, exchange, logs };
}

/** Close every test listener before restoring the provider and log configuration. */
async function closeServers()
{
  for (const app of servers.splice(0))
    await app.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  readActiveMember.mockReset();
}
afterEach(closeServers);

/** Check that each signed command belongs to this session and member. */
async function signsMemberCommands()
{
  const { app, exchange, memberId, providers, chatGptLink } = fixture();
  const connected = { status: outcome.Connected, email: 'alice@example.test' };
  const calls = [
    { action: { action: actionName.Read }, result: connected },
    { action: start, result: redirect },
    { action: { action: actionName.Disconnect }, result: { status: outcome.Ready } },
  ];
  for (const { action, result } of calls) {
    exchange.mockResolvedValueOnce(Response.json(result));
    const response = action.action === actionName.Read ? await app.inject({ url, headers: { cookie } })
      : await app.inject({ method: HttpMethod.Write, url, headers, payload: action });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(chatGptResultSchema.parse(response.json()), result);
    assert.equal(response.headers['cache-control'], noCache);
    assert.equal(response.headers['referrer-policy'], noReferrer);
    const raw = { ...context, ...action };
    const memberIdCheck = expect(memberId);
    memberIdCheck.toHaveBeenLastCalledWith(silo, config.issuerUrl, session.sub);
    const readActiveMemberCheck = expect(readActiveMember);
    readActiveMemberCheck.toHaveBeenLastCalledWith(providers.store, providers.binding, ActorId.Alice);
    const chatGptLinkCheck = expect(chatGptLink);
    chatGptLinkCheck.toHaveBeenLastCalledWith({ silo, memberId: ActorId.Alice,
      commandDigest: sha256HexOfJson(raw) });
    const signal = exchange.mock.lastCall?.[1]?.signal;
    assert.ok(signal instanceof AbortSignal);
    const exchangeCheck = expect(exchange);
    exchangeCheck.toHaveBeenLastCalledWith('https://models.invalid/personal-plan', {
      method: HttpMethod.Write, headers: { authorization: 'Bearer private-link-token',
        'content-type': 'application/json' }, body: JSON.stringify(raw),
      redirect: 'error', signal,
    });
  }
}

it('signs status, start and disconnect for the active member and the exact session',
  signsMemberCommands);

/** Verify access checks before the first credential can be issued. */
async function requiresActiveMember()
{
  const { app, providers, memberId, chatGptLink } = fixture();
  assert.equal((await app.inject({ url })).statusCode, 401);
  const foreign = encodeSession(config, { ...session, orgId: 'another-org' });
  const badCookie = { cookie: config.cookieName + '=' + foreign };
  assert.equal((await app.inject({ url, headers: badCookie })).statusCode, 403);
  providers.binding.silo = 'another';
  assert.equal((await app.inject({ url, headers })).statusCode, 403);
  providers.binding.silo = silo;
  memberId.mockResolvedValueOnce(undefined);
  assert.equal((await app.inject({ url, headers })).statusCode, 403);
  readActiveMember.mockRejectedValueOnce(new MemberAccessRefused());
  assert.equal((await app.inject({ method: HttpMethod.Write, url, headers, payload: start })).statusCode, 403);
  readActiveMember.mockRejectedValueOnce(new AuthorityApplying());
  assert.equal((await app.inject({ url, headers })).statusCode, 425);
  readActiveMember.mockRejectedValueOnce(new MemberAccessRefused());
  const denied = await app.inject({ url: callback + 'code=one&state=abc', headers });
  assert.equal(denied.headers.location, failedAccount);
  assert.equal(chatGptLink.mock.calls.length, 0);
}

it('checks the session, organisation, binding and saved IAM membership before signing',
  requiresActiveMember);

/** Reject untrusted origins and extra identity fields before dispatch. */
async function rejectsInvalidCommands()
{
  const { app, chatGptLink } = fixture();
  for (const requestHeaders of [{ cookie }, { cookie, origin: 'https://evil.invalid' }]) {
    const response = await app.inject({ method: HttpMethod.Write, url, headers: requestHeaders, payload: start });
    assert.equal(response.statusCode, 403);
  }
  for (const payload of [{ ...start, memberId: ActorId.Bob }, { ...start, returnTo: 'https://evil.invalid' },
    { action: actionName.Callback }, { action: actionName.Read }, { action: actionName.Disconnect, returnTo: account },
    { ...start, sessionDigest: context.sessionDigest }, { ...start, origin }]) {
    const response = await app.inject({ method: HttpMethod.Write, url, headers, payload });
    assert.equal(response.statusCode, 400);
  }
  const invalid = await app.inject({ method: HttpMethod.Write, url,
    headers: { ...headers, 'content-type': 'application/json' }, payload: '{broken-private-value' });
  assert.equal(invalid.statusCode, 400);
  assert.doesNotMatch(invalid.body, /broken-private-value/u);
  assert.equal((await app.inject({ url: url + '?member=bob', headers })).statusCode, 400);
  assert.equal(chatGptLink.mock.calls.length, 0);
}

it('refuses cross-origin changes, unsupported actions, injected identity and extra input',
  rejectsInvalidCommands);

/** Keep the authorisation code on Server and use the saved destination. */
async function exchangesPrivateCallback()
{
  const { app, exchange, chatGptLink, logs } = fixture();
  exchange.mockResolvedValueOnce(Response.json({ status: outcome.Connected, returnTo: spending }));
  const response = await app.inject({ url: callback + 'state=private-state&code=private-code&scope=openid&iss=https%3A%2F%2Fauth.openai.com',
    headers: { cookie } });
  assert.equal(response.statusCode, 303);
  assert.equal(response.headers.location, '/org/spending?chatgpt=connected');
  assert.equal(response.headers['cache-control'], noCache);
  assert.equal(response.headers['referrer-policy'], noReferrer);
  const raw = { ...context, action: actionName.Callback, state: privateCallbackNonce, code: 'private-code' };
  const chatGptLinkCheck = expect(chatGptLink);
  chatGptLinkCheck.toHaveBeenCalledWith({ silo, memberId: ActorId.Alice,
    commandDigest: sha256HexOfJson(raw) });
  assert.equal(exchange.mock.calls[0]?.[1]?.body, JSON.stringify(raw));
  assert.doesNotMatch(response.body + logs.join(''), /private-|chatgpt\/callback/u);
  exchange.mockResolvedValueOnce(Response.json({ status: outcome.Cancelled, returnTo: account }));
  const cancelled = await app.inject({ url: callback + 'state=abc&error=access_denied&error_description=private',
    headers: { cookie } });
  assert.equal(cancelled.headers.location, '/account?chatgpt=cancelled');
  assert.equal(exchange.mock.calls[1]?.[1]?.body, JSON.stringify({
    ...context, action: actionName.Callback, state: providerNonce, denied: true }));
}

it('exchanges a callback only on the server and redirects using the saved destination',
  exchangesPrivateCallback);

/** Distinguish an upstream failure from cancellation and pending consent. */
async function handlesProviderOutcomes()
{
  const { app, exchange } = fixture();
  exchange.mockResolvedValueOnce(Response.json({ status: outcome.Failed, returnTo: spending }));
  const failed = await app.inject({ url: callback + 'state=abc&error=server_error', headers });
  assert.equal(failed.headers.location, '/org/spending?chatgpt=failed');
  assert.equal(exchange.mock.calls[0]?.[1]?.body, JSON.stringify({
    ...context, action: actionName.Callback, state: providerNonce, denied: false }));
  for (const status of [outcome.Consent, outcome.Expired]) {
    exchange.mockResolvedValueOnce(Response.json({ status, returnTo: account }));
    const response = await app.inject({ url: callback + 'state=abc&code=one', headers });
    assert.equal(response.headers.location, status === outcome.Expired
      ? failedAccount : consentAccount);
  }
}

it('keeps provider errors distinct from cancellation and accepts only safe callback outcomes',
  handlesProviderOutcomes);

/** Refuse duplicate, incomplete and caller-directed redirects. */
async function rejectsMalformedCallback()
{
  const { app, chatGptLink } = fixture();
  for (const query of ['code=x', 'state=abc', 'state=&code=x', 'state=abc&code=',
    'state=abc&code=x&code=y', 'state=abc&state=def&code=x', 'state=abc&code=x&error=denied',
    'state=abc&code=x&iss=https%3A%2F%2Fevil.invalid', 'state=abc&error=denied&error=twice', 'state=abc&code=x&returnTo=spending', 'state=abc&code=%0a']) {
    const response = await app.inject({ url: callback + query, headers });
    assert.equal(response.statusCode, 303);
    assert.equal(response.headers.location, failedAccount);
  }
  const missing = await app.inject({ url: callback + 'state=abc&code=x' });
  assert.equal(missing.headers.location, failedAccount);
  assert.equal(chatGptLink.mock.calls.length, 0);
}

it('never dispatches malformed callbacks, duplicate values or caller-selected destinations',
  rejectsMalformedCallback);

/** Reject untrusted provider replies without exposing tokens or account details. */
async function withholdsPrivateFailures()
{
  const { app, exchange, logs } = fixture();
  for (const result of [{ ...redirect, url: 'https://evil.invalid/' },
    { ...redirect, url: 'https://auth.openai.com/other' },
    { status: outcome.Connected, access_token: 'private-token' }]) {
    exchange.mockResolvedValueOnce(Response.json(result));
    const response = await app.inject({ method: HttpMethod.Write, url, headers, payload: start });
    assert.equal(response.statusCode, 503);
    assert.deepEqual(chatGptResultSchema.parse(response.json()), { status: outcome.Unavailable });
  }
  exchange.mockResolvedValueOnce(Response.json(redirect));
  assert.equal((await app.inject({ url, headers })).statusCode, 503);
  exchange.mockResolvedValueOnce(Response.json({ status: outcome.Connected, returnTo: 'https://evil.invalid' }));
  exchange.mockRejectedValueOnce(new Error('private-failure'));
  for (let i = 0; i < 2; i++) {
    const response = await app.inject({ url: callback + 'state=abc&code=private-code', headers });
    assert.equal(response.headers.location, failedAccount);
  }
  exchange.mockResolvedValueOnce(new Response('private-error', { status: 403 }));
  const blocked = await app.inject({ url, headers });
  assert.equal(blocked.statusCode, 403);
  assert.deepEqual(refusal.parse(blocked.json()), { status: outcome.Refused });
  exchange.mockRejectedValueOnce(new Error('private-failure'));
  const failed = await app.inject({ url, headers });
  assert.equal(failed.statusCode, 503);
  assert.deepEqual(chatGptResultSchema.parse(failed.json()), { status: outcome.Unavailable });
  assert.doesNotMatch(logs.join(''), /private-/u);
}

it('rejects untrusted redirects, unexpected fields and upstream failures without leaking details',
  withholdsPrivateFailures);

/** Keep both writes blocked during recovery and allow a safe status read. */
async function holdsWritesDuringRestore()
{
  const { app, providers, exchange } = fixture(true);
  const post = await app.inject({ method: HttpMethod.Write, url, headers, payload: start });
  const get = await app.inject({ url: callback + 'code=x&state=abc', headers });
  for (const response of [post, get]) {
    assert.equal(response.statusCode, 503);
    assert.equal(response.headers['cache-control'], noCache);
    assert.equal(response.headers['referrer-policy'], noReferrer);
  }
  delete providers.verification;
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(chatGptResultSchema.parse(response.json()), { status: outcome.Unavailable });
  assert.equal(exchange.mock.calls.length, 0);
}

it('holds both kinds of write during restore and handles unavailable configuration',
  holdsWritesDuringRestore);

/** Keep current limits visible and remove stale usage and disconnected accounts. */
async function returnsCurrentUsage()
{
  const { app, exchange } = fixture();
  const checkedAt = Math.floor(Date.now() / 1000);
  const window = { usedPercent: 60, resetsAt: checkedAt + 600, windowDurationMins: 300 };
  const usage = { checkedAt, windows: [window], manualResets: { availableCount: 0, expiresAt: [] } };
  const linked = { status: outcome.Connected, email: 'alice@example.test' };
  const current = { ...linked, usage };
  exchange.mockResolvedValueOnce(Response.json({ ...current, returnTo: spending }));
  const response = await app.inject({ url, headers: { cookie } });
  assert.deepEqual(chatGptResultSchema.parse(response.json()), current);
  assert.equal(response.headers['cache-control'], noCache);
  const staleAfterSeconds = 300;
  const stale = { ...usage, checkedAt: checkedAt - staleAfterSeconds };
  exchange.mockResolvedValueOnce(Response.json({ ...linked, usage: stale }));
  const second = await app.inject({ url, headers: { cookie } });
  assert.deepEqual(chatGptResultSchema.parse(second.json()), linked);
  exchange.mockResolvedValueOnce(Response.json(current));
  const third = await app.inject({ method: HttpMethod.Write, url, headers, payload: { action: actionName.Disconnect } });
  assert.deepEqual(chatGptResultSchema.parse(third.json()), linked);
}

it('returns only current limits with a private status read and retires stale readings',
  returnsCurrentUsage);
