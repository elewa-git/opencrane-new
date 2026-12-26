import { encodeSession } from '@opencrane/auth/session';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { MemberAccessRefused } from '@opencrane/people';
import { AuthorityApplying } from '@opencrane/people';
import { afterEach, expect, it, vi } from 'vitest';
import type { ProviderOptions } from '../../../src/providers/routes.ts';
import { buildServer } from '../../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

const readActiveMember = vi.hoisted(() => vi.fn());
vi.mock('@opencrane/people', async (importOriginal) => {
  const models = await importOriginal<typeof import('@opencrane/people')>();
  return { ...models, readActiveMember };
});

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const origin = new URL(config.redirectUri).origin;
const url = '/api/me/chatgpt';
const callback = url + '/callback?';
const session = { sub: 'oidc-alice', orgId: 'org-acme', roles: [], authTime: 1, exp: 2000000000 };
const encoded = encodeSession(config, session);
const cookie = config.cookieName + '=' + encoded;
const context = { sessionDigest: sha256HexOfJson(encoded), origin };
const headers = { origin, cookie };
const start = { action: 'start', returnTo: 'spending' };
const redirect = { status: 'redirect', url: 'https://auth.openai.com/api/accounts/authorize?state=abc' };
const servers: ReturnType<typeof buildServer>[] = [];

function fixture(readOnly = false) {
  vi.stubEnv('LOG_LEVEL', 'info');
  const logs: string[] = [];
  const chatGptLink = vi.fn().mockResolvedValue({ id: 'one', value: 'private-link-token', expiresAt: 1 });
  const memberId = vi.fn().mockResolvedValue('alice');
  const exchange = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', exchange);
  readActiveMember.mockResolvedValue('member');
  // The mocked membership check is the only consumer of this store.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
  const store = {} as EventStore;
  const binding = { silo: 'acme', apiUrl: 'https://iam.invalid', storeId: 'store',
    authorizationModelId: 'model' };
  const providers: ProviderOptions = { silo: 'acme', store, binding, db: { query: vi.fn() },
    feed: { memberId }, verification: { decisionUrl: 'https://models.invalid',
      tokens: { providerVerification: vi.fn(), chatGptLink } } };
  const app = buildServer(config, { providers, readOnly,
    logDestination: { write: (line: string) => void logs.push(line) } });
  servers.push(app);
  return { app, providers, chatGptLink, memberId, exchange, logs };
}

afterEach(async () => {
  for (const app of servers.splice(0)) await app.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  readActiveMember.mockReset();
});

it('signs status, start and disconnect for the active member and the exact session', async () => {
  const { app, exchange, memberId, providers, chatGptLink } = fixture();
  const connected = { status: 'connected', email: 'alice@example.test' };
  const calls = [
    { action: { action: 'status' }, result: connected },
    { action: start, result: redirect },
    { action: { action: 'disconnect' }, result: { status: 'ready' } },
  ];
  for (const { action, result } of calls) {
    exchange.mockResolvedValueOnce(Response.json(result));
    const response = action.action === 'status' ? await app.inject({ url, headers: { cookie } })
      : await app.inject({ method: 'POST', url, headers, payload: action });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(result);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    const raw = { ...context, ...action };
    expect(memberId).toHaveBeenLastCalledWith('acme', config.issuerUrl, session.sub);
    expect(readActiveMember).toHaveBeenLastCalledWith(providers.store, providers.binding, 'alice');
    expect(chatGptLink).toHaveBeenLastCalledWith({ silo: 'acme', memberId: 'alice',
      commandDigest: sha256HexOfJson(raw) });
    const signal = exchange.mock.lastCall?.[1]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(exchange).toHaveBeenLastCalledWith('https://models.invalid/personal-plan', {
      method: 'POST', headers: { authorization: 'Bearer private-link-token',
        'content-type': 'application/json' }, body: JSON.stringify(raw),
      redirect: 'error', signal,
    });
  }
});

it('checks the session, organisation, binding and saved IAM membership before signing', async () => {
  const { app, providers, memberId, chatGptLink } = fixture();
  expect((await app.inject({ url })).statusCode).toBe(401);
  const foreign = encodeSession(config, { ...session, orgId: 'another-org' });
  const badCookie = { cookie: config.cookieName + '=' + foreign };
  expect((await app.inject({ url, headers: badCookie })).statusCode).toBe(403);
  providers.binding.silo = 'another';
  expect((await app.inject({ url, headers })).statusCode).toBe(403);
  providers.binding.silo = 'acme';
  memberId.mockResolvedValueOnce(undefined);
  expect((await app.inject({ url, headers })).statusCode).toBe(403);
  readActiveMember.mockRejectedValueOnce(new MemberAccessRefused());
  expect((await app.inject({ method: 'POST', url, headers, payload: start })).statusCode).toBe(403);
  readActiveMember.mockRejectedValueOnce(new AuthorityApplying());
  expect((await app.inject({ url, headers })).statusCode).toBe(425);
  readActiveMember.mockRejectedValueOnce(new MemberAccessRefused());
  const denied = await app.inject({ url: callback + 'code=one&state=abc', headers });
  expect(denied.headers.location).toBe('/account?chatgpt=failed');
  expect(chatGptLink).not.toHaveBeenCalled();
});

it('refuses cross-origin changes, unsupported actions, injected identity and extra input', async () => {
  const { app, chatGptLink } = fixture();
  for (const h of [{ cookie }, { cookie, origin: 'https://evil.invalid' }]) {
    const response = await app.inject({ method: 'POST', url, headers: h, payload: start });
    expect(response.statusCode).toBe(403);
  }
  for (const payload of [{ ...start, memberId: 'bob' }, { ...start, returnTo: 'https://evil.invalid' },
    { action: 'callback' }, { action: 'status' }, { action: 'disconnect', returnTo: 'account' },
    { ...start, sessionDigest: context.sessionDigest }, { ...start, origin }]) {
    const response = await app.inject({ method: 'POST', url, headers, payload });
    expect(response.statusCode).toBe(400);
  }
  const invalid = await app.inject({ method: 'POST', url,
    headers: { ...headers, 'content-type': 'application/json' }, payload: '{broken-private-value' });
  expect(invalid.statusCode).toBe(400);
  expect(invalid.body).not.toContain('broken-private-value');
  expect((await app.inject({ url: url + '?member=bob', headers })).statusCode).toBe(400);
  expect(chatGptLink).not.toHaveBeenCalled();
});

it('exchanges a callback only on the server and redirects using the saved destination', async () => {
  const { app, exchange, chatGptLink, logs } = fixture();
  exchange.mockResolvedValueOnce(Response.json({ status: 'connected', returnTo: 'spending' }));
  const response = await app.inject({ url: callback + 'state=private-state&code=private-code&scope=openid&iss=https%3A%2F%2Fauth.openai.com',
    headers: { cookie } });
  expect(response.statusCode).toBe(303);
  expect(response.headers.location).toBe('/org/spending?chatgpt=connected');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['referrer-policy']).toBe('no-referrer');
  const raw = { ...context, action: 'callback', state: 'private-state', code: 'private-code' };
  expect(chatGptLink).toHaveBeenCalledWith({ silo: 'acme', memberId: 'alice',
    commandDigest: sha256HexOfJson(raw) });
  expect(exchange.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(raw));
  expect(response.body + logs.join('')).not.toMatch(/private-|chatgpt\/callback/u);
  exchange.mockResolvedValueOnce(Response.json({ status: 'cancelled', returnTo: 'account' }));
  const cancelled = await app.inject({ url: callback + 'state=abc&error=access_denied&error_description=private',
    headers: { cookie } });
  expect(cancelled.headers.location).toBe('/account?chatgpt=cancelled');
  expect(exchange.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({
    ...context, action: 'callback', state: 'abc', denied: true }));
});

it('keeps provider errors distinct from cancellation and accepts only safe callback outcomes', async () => {
  const { app, exchange } = fixture();
  exchange.mockResolvedValueOnce(Response.json({ status: 'failed', returnTo: 'spending' }));
  const failed = await app.inject({ url: callback + 'state=abc&error=server_error', headers });
  expect(failed.headers.location).toBe('/org/spending?chatgpt=failed');
  expect(exchange.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({
    ...context, action: 'callback', state: 'abc', denied: false }));
  for (const status of ['needs_consent', 'expired']) {
    exchange.mockResolvedValueOnce(Response.json({ status, returnTo: 'account' }));
    const response = await app.inject({ url: callback + 'state=abc&code=one', headers });
    expect(response.headers.location).toBe(status === 'expired'
      ? '/account?chatgpt=failed' : '/account?chatgpt=needs_consent');
  }
});

it('never dispatches malformed callbacks, duplicate values or caller-selected destinations', async () => {
  const { app, chatGptLink } = fixture();
  for (const query of ['code=x', 'state=abc', 'state=&code=x', 'state=abc&code=',
    'state=abc&code=x&code=y', 'state=abc&state=def&code=x', 'state=abc&code=x&error=denied',
    'state=abc&code=x&iss=https%3A%2F%2Fevil.invalid', 'state=abc&error=denied&error=twice', 'state=abc&code=x&returnTo=spending', 'state=abc&code=%0a']) {
    const response = await app.inject({ url: callback + query, headers });
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe('/account?chatgpt=failed');
  }
  const missing = await app.inject({ url: callback + 'state=abc&code=x' });
  expect(missing.headers.location).toBe('/account?chatgpt=failed');
  expect(chatGptLink).not.toHaveBeenCalled();
});

it('rejects untrusted redirects, unexpected fields and upstream failures without leaking details', async () => {
  const { app, exchange, logs } = fixture();
  for (const result of [{ ...redirect, url: 'https://evil.invalid/' },
    { ...redirect, url: 'https://auth.openai.com/other' },
    { status: 'connected', access_token: 'private-token' }]) {
    exchange.mockResolvedValueOnce(Response.json(result));
    const response = await app.inject({ method: 'POST', url, headers, payload: start });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
  }
  exchange.mockResolvedValueOnce(Response.json(redirect));
  expect((await app.inject({ url, headers })).statusCode).toBe(503);
  exchange.mockResolvedValueOnce(Response.json({ status: 'connected', returnTo: 'https://evil.invalid' }));
  exchange.mockRejectedValueOnce(new Error('private-failure'));
  for (let i = 0; i < 2; i++) {
    const response = await app.inject({ url: callback + 'state=abc&code=private-code', headers });
    expect(response.headers.location).toBe('/account?chatgpt=failed');
  }
  exchange.mockResolvedValueOnce(new Response('private-error', { status: 403 }));
  const blocked = await app.inject({ url, headers });
  expect(blocked.statusCode).toBe(403);
  expect(blocked.json()).toEqual({ status: 'refused' });
  exchange.mockRejectedValueOnce(new Error('private-failure'));
  const failed = await app.inject({ url, headers });
  expect(failed.statusCode).toBe(503);
  expect(failed.json()).toEqual({ status: 'unavailable' });
  expect(logs.join('')).not.toContain('private-');
});

it('holds both kinds of write during restore and handles unavailable configuration', async () => {
  const { app, providers, exchange } = fixture(true);
  const post = await app.inject({ method: 'POST', url, headers, payload: start });
  const get = await app.inject({ url: callback + 'code=x&state=abc', headers });
  for (const response of [post, get]) {
    expect(response.statusCode).toBe(503);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
  }
  delete providers.verification;
  const response = await app.inject({ url, headers });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'unavailable' });
  expect(exchange).not.toHaveBeenCalled();
});

it('returns only current limits with a private status read and retires stale readings', async () => {
  const { app, exchange } = fixture();
  const checkedAt = Math.floor(Date.now() / 1000);
  const window = { usedPercent: 60, resetsAt: checkedAt + 600, windowDurationMins: 300 };
  const usage = { checkedAt, windows: [window], manualResets: { availableCount: 0, expiresAt: [] } };
  const linked = { status: 'connected', email: 'alice@example.test' };
  const current = { ...linked, usage };
  exchange.mockResolvedValueOnce(Response.json({ ...current, returnTo: 'spending' }));
  const response = await app.inject({ url, headers: { cookie } });
  expect(response.json()).toEqual(current);
  expect(response.headers['cache-control']).toBe('no-store');
  const stale = { ...usage, checkedAt: checkedAt - 300 };
  exchange.mockResolvedValueOnce(Response.json({ ...linked, usage: stale }));
  const second = await app.inject({ url, headers: { cookie } });
  expect(second.json()).toEqual(linked);
  exchange.mockResolvedValueOnce(Response.json(current));
  const third = await app.inject({ method: 'POST', url, headers, payload: { action: 'disconnect' } });
  expect(third.json()).toEqual(linked);
});
