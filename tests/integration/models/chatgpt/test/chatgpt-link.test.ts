import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ChatGptCommand } from '@opencrane/protocol-models-chatgpt';
import type { UsageAccount } from '@opencrane/models-chatgpt-plan/usage';
import { linkLogger } from '@opencrane/models-chatgpt-plan/diagnostics';
import { createChatGptGrantsFromFile, createChatGptLinkFromFile } from '@opencrane/models-chatgpt-link';
import type { ChatGptLink } from '@opencrane/models-chatgpt-link/types';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';

const issuer = 'https://auth.openai.com';
const discovery = { issuer, authorization_endpoint: issuer + '/api/accounts/authorize',
  token_endpoint: issuer + '/api/accounts/oauth/token',
  jwks_uri: issuer + '/.well-known/jwks.json' };
const origin = 'https://assistant.example.com';
const clientId = 'approved-test-client';
const redirectUri = origin + '/api/me/chatgpt/callback';
const registration = { clientId, redirectUri, approvedForHostedPlan: true,
  tokenEndpointAuthMethod: 'client_secret_basic', clientSecret: 'demo secret',
  encryptionKey: Buffer.alloc(32, 4).toString('base64') };
const scope = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const session = { sessionDigest: 'a'.repeat(64), origin };
const start = { ...session, action: 'start', returnTo: 'spending' } as const;
const status = { ...session, action: 'status' } as const;
const disconnect = { ...session, action: 'disconnect' } as const;
const email = 'fixture@example.com';
const keys = await generateKeyPair('RS256');
const jwk = { ...await exportJWK(keys.publicKey), kid: 'test-key', alg: 'RS256' };
let path: string;
let directory: string;
let config: string;
let link: ChatGptLink;
let redirect: URL;
let issued: number;
let wrong: string;
let exchanges: number;
const fresh = vi.fn(async function confirmMembership() {});

async function standIn(input: string | URL | Request, init?: RequestInit) {
  const url = input instanceof Request ? input.url : String(input);
  expect(init?.redirect).toBe('error');
  if (url === issuer + '/.well-known/openid-configuration') {
    if (wrong === 'disconnect during discovery') await invoke(disconnect);
    if (wrong === 'discovery') {
      return Response.json({ ...discovery, token_endpoint: 'https://other.example.com/token' });
    }
    return Response.json(discovery);
  }
  if (url === discovery.jwks_uri) return Response.json({ keys: [jwk] });
  if (url !== discovery.token_endpoint) throw new Error('Unexpected provider request');
  exchanges++;
  if (!(init?.body instanceof URLSearchParams)) throw new Error('Invalid body');
  const form = init.body;
  const verifier = form.get('code_verifier')!;
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  expect(challenge).toBe(redirect.searchParams.get('code_challenge'));
  expect(form.get('code')).toBe('one-use-code');
  expect(form.get('redirect_uri')).toBe(redirectUri);
  expect(form.get('resource')).toBe('https://api.openai.com/v1');
  expect(form.get('client_id')).toBe(clientId);
  expect(form.has('client_secret')).toBe(false);
  const basic = Buffer.from(clientId + ':demo+secret').toString('base64');
  const headers = new Headers(init?.headers);
  expect(headers.get('authorization')).toBe(wrong === 'public' ? null : 'Basic ' + basic);
  const payload = { iss: issuer, sub: 'account-1', aud: clientId, iat: issued, exp: issued + 300,
    email, email_verified: wrong !== 'unverified', nonce: redirect.searchParams.get('nonce') };
  if (['iss', 'aud', 'sub', 'nonce', 'azp'].includes(wrong)) Reflect.set(payload, wrong, 'bad');
  if (wrong === 'expired') payload.exp = issued - 1;
  const token = await new SignJWT(payload).setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .sign(keys.privateKey);
  if (wrong === 'stale membership') fresh.mockRejectedValue(new Error('Access revoked'));
  if (wrong === 'disconnect') await invoke(disconnect);
  return Response.json({ id_token: wrong === 'signature' ? token + 'x' : token,
    scope: wrong === 'identity' ? 'openid profile email' : scope, token_type: 'Bearer',
    expires_in: 600, access_token: 'hidden-access', refresh_token: 'hidden-refresh' });
}
function invoke(command: ChatGptCommand, silo = 'one', member = 'alice') {
  return link(silo, member, command, fresh);
}
async function setup() {
  path = await mkdtemp(tmpdir() + '/chatgpt-test-');
  config = path + '/config.json';
  directory = path + '/private';
  await writeFile(config, JSON.stringify({ ...registration, directory }));
  vi.stubGlobal('fetch', standIn);
  fresh.mockReset();
  wrong = '';
  exchanges = 0;
  issued = Math.floor(Date.now() / 1000);
  link = await createChatGptLinkFromFile(config);
}
beforeEach(setup);
async function cleanup() {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(path, { recursive: true, force: true });
}
afterEach(cleanup);

async function begin() {
  const result = await invoke(start);
  if (result.status !== 'redirect') throw new Error('Missing sign-in redirect');
  redirect = new URL(result.url);
  expect(redirect.origin + redirect.pathname).toBe(discovery.authorization_endpoint);
  const query = redirect.searchParams;
  expect(query.get('redirect_uri')).toBe(redirectUri);
  expect(query.get('client_id')).toBe(clientId);
  expect(query.get('code_challenge_method')).toBe('S256');
  expect(query.get('nonce')).toHaveLength(43);
  expect(new Set(query.get('scope')?.split(' '))).toEqual(new Set(scope.split(' ')));
  expect(result.url).not.toContain(session.sessionDigest);
  expect(result.url).not.toContain('secret');
  return { action: 'callback' as const, ...session, state: query.get('state')!, code: 'one-use-code' };
}

async function connects() {
  expect(await invoke(status)).toEqual({ status: 'ready' });
  const callback = await begin();
  const results = await Promise.all([invoke(callback), invoke(callback)]);
  expect(results).toContainEqual({ status: 'connected', email, returnTo: 'spending' });
  expect(results).toContainEqual({ status: 'failed' });
  expect(exchanges).toBe(1);
  const files = await readdir(directory);
  expect(files).toHaveLength(1);
  const file = directory + '/' + files[0];
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  const encrypted = await readFile(file, 'utf8');
  expect(encrypted).not.toMatch(/hidden-access|hidden-refresh|example.com|account-1/u);
  link = await createChatGptLinkFromFile(config);
  expect(await invoke(status)).toEqual({ status: 'connected', email });
  expect(await invoke(status, 'two')).toEqual({ status: 'ready' });
  expect(await invoke(status, 'one', 'bob')).toEqual({ status: 'ready' });
  const pending = await begin();
  expect(await invoke(disconnect)).toEqual({ status: 'ready' });
  expect(await invoke(pending)).toEqual({ status: 'failed' });
  expect(await readdir(directory)).toEqual([]);
  expect(exchanges).toBe(1);
}
it('binds a single verified grant to its tenant and member and erases it on disconnect', connects);

async function bindsAttempt() {
  const callback = await begin();
  const otherSession = { ...callback, sessionDigest: 'b'.repeat(64) };
  expect(await invoke(otherSession)).toEqual({ status: 'failed' });
  expect(await invoke(callback, 'other')).toEqual({ status: 'failed' });
  expect(await invoke(callback, 'one', 'other')).toEqual({ status: 'failed' });
  expect(await invoke({ ...callback, state: 'different' })).toEqual({ status: 'failed' });
  expect((await invoke({ ...callback, origin: 'https://not-here.example.com' })).status)
    .not.toBe('connected');
  const denied = { ...session, action: 'callback' as const, state: callback.state, denied: true };
  expect(await invoke(denied)).toEqual({ status: 'cancelled', returnTo: 'spending' });
  expect(await invoke(callback)).toEqual({ status: 'failed' });
  expect(exchanges).toBe(0);
}
it('binds cancellation to the exact session, origin, tenant, member and state', bindsAttempt);
async function refusesInvalid(reason: string) {
  const callback = await begin();
  wrong = reason;
  const result = await invoke(callback);
  expect(result.status).toBe(reason === 'identity' ? 'needs_consent' : 'failed');
  expect(exchanges).toBe(1);
  fresh.mockReset();
  expect(await invoke(status)).toEqual({ status: 'ready' });
  expect(await invoke(callback)).toEqual({ status: 'failed' });
}
it.each(['iss', 'aud', 'azp', 'nonce', 'signature', 'expired', 'identity', 'disconnect',
  'stale membership'])('refuses %s without retaining a credential or replaying the code',
  refusesInvalid);
async function refusesDiscovery(reason: string) {
  wrong = reason;
  expect((await invoke(start)).status).not.toBe('redirect');
  expect(exchanges).toBe(0);
}
it.each(['discovery', 'disconnect during discovery'])(
  'rejects untrusted or superseded discovery (%s)', refusesDiscovery);

async function refusesConfig(patch: object) {
  await writeFile(config, JSON.stringify({ ...registration, directory, ...patch }));
  await expect(createChatGptLinkFromFile(config)).rejects.toThrow('ChatGPT sign-in configuration unavailable');
}
it.each([{ approvedForHostedPlan: false }, { clientId: 'dynamic_agent_client' },
  { redirectUri: 'http://localhost/api/me/chatgpt/callback' }, { encryptionKey: 'bad' },
  { redirectUri: origin + '/api/me/chatgpt/callback?code=x' }])(
  'refuses invalid or unapproved hosted registration %#', refusesConfig);

async function handlesExpiry() {
  const callback = await begin();
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue((issued + 610) * 1000);
  expect((await invoke(callback)).status).toBe('expired');
  expect(exchanges).toBe(0);
  clock.mockReturnValue(issued * 1000);
  expect((await invoke(await begin())).status).toBe('connected');
  clock.mockReturnValue((issued + 610) * 1000);
  expect((await invoke(status)).status).toBe('expired');
}
it('expires pending and connected accounts without contacting a paid API', handlesExpiry);

async function protectsOwner() {
  expect((await invoke(await begin())).status).toBe('connected');
  const [first] = await readdir(directory);
  const encrypted = await readFile(directory + '/' + first, 'utf8');
  const other = await invoke(start, 'one', 'bob');
  if (other.status !== 'redirect') throw new Error('Did not start');
  redirect = new URL(other.url);
  const state = redirect.searchParams.get('state')!;
  const callback = { ...session, action: 'callback', state, code: 'one-use-code' } as const;
  expect((await invoke(callback, 'one', 'bob')).status).toBe('connected');
  const second = (await readdir(directory)).find(file => file !== first)!;
  await writeFile(directory + '/' + second, encrypted);
  expect(await invoke(status, 'one', 'bob')).toEqual({ status: 'failed' });
  await writeFile(directory + '/' + first, encrypted + 'x');
  expect(await invoke(status)).toEqual({ status: 'failed' });
  expect(await invoke(disconnect)).toEqual({ status: 'ready' });
}
it('rejects moved or altered ciphertext even for two members sharing an installation', protectsOwner);

async function protectsGrant() {
  expect((await invoke(await begin())).status).toBe('connected');
  const previous = await begin();
  const current = await begin();
  expect(await invoke(previous)).toEqual({ status: 'failed' });
  wrong = 'sub';
  expect((await invoke(current)).status).toBe('failed');
  expect(await invoke(status)).toEqual({ status: 'connected', email });
  wrong = 'unverified';
  expect(await invoke(await begin())).toEqual({ status: 'connected', returnTo: 'spending' });
  expect(await invoke(status)).toEqual({ status: 'connected' });
  expect(await readdir(directory)).toHaveLength(1);
}
it('requires disconnect to switch identities and hides unverified email on renewal', protectsGrant);

async function publicClient() {
  await writeFile(config, JSON.stringify({ ...registration, directory, clientSecret: undefined,
    tokenEndpointAuthMethod: 'none' }));
  link = await createChatGptLinkFromFile(config);
  wrong = 'public';
  const callback = await begin();
  link = await createChatGptLinkFromFile(config);
  expect(await invoke(callback)).toEqual({ status: 'failed' });
  expect((await invoke(await begin())).status).toBe('connected');
  expect(exchanges).toBe(1);
}
it('supports registered public PKCE clients and drops pending attempts on restart', publicClient);

async function denyQueuedDisconnect() {
  expect((await invoke(await begin())).status).toBe('connected');
  fresh.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Access changed'));
  expect(await invoke(disconnect)).toEqual({ status: 'failed' });
  expect(await invoke(status)).toEqual({ status: 'connected', email });
}
it('rechecks access inside the queued disconnect before erasing the grant', denyQueuedDisconnect);

async function safeDiagnostics() {
  const warn = vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  wrong = 'discovery';
  expect(await invoke(start)).toEqual({ status: 'failed' });
  wrong = 'signature';
  expect((await invoke(await begin())).status).toBe('failed');
  fresh.mockRejectedValueOnce(new Error('hidden-access: one-use-code'));
  expect(await invoke(status)).toEqual({ status: 'failed' });
  fresh.mockRejectedValueOnce(new MemberAccessRefused());
  expect(await invoke(status)).toEqual({ status: 'failed' });
  wrong = '';
  expect((await invoke(await begin())).status).toBe('connected');
  const [filename] = await readdir(directory);
  await writeFile(directory + '/' + filename, 'hidden-refresh: invalid');
  expect(await invoke(status)).toEqual({ status: 'failed' });
  expect((await invoke(await begin())).status).toBe('failed');
  await rm(directory, { recursive: true });
  await writeFile(directory, 'not a directory');
  expect(await invoke(disconnect)).toEqual({ status: 'failed' });
  const operations = ['authorization', 'exchange', 'membership', 'read', 'persist', 'remove'];
  expect(warn.mock.calls).toEqual(operations.map(operation => [
    { operation, category: 'unavailable' }, 'ChatGPT link failed',
  ]));
}
it('logs only fixed operational categories and skips ordinary access denials', safeDiagnostics);

it('keeps packaged grants on their dedicated volume', async () => {
  await expect(createChatGptLinkFromFile(config, directory)).resolves.toBeTypeOf('function');
  await expect(createChatGptLinkFromFile(config, '/another/store')).rejects.toThrow('dedicated grant directory');
});

it('shows only the connected account’s current Codex limits without consuming a reset or renewing', async () => {
  const primary = { windowDurationMins: 300, resetsAt: issued + 500, usedPercent: 55 };
  const secondary = { windowDurationMins: 10080, resetsAt: issued + 950, usedPercent: 2 };
  const credits = [{ id: 'private', resetType: 'codexRateLimits', status: 'available',
    expiresAt: issued + 600, title: 'private detail' }];
  const summary = { availableCount: 3, credits };
  const limits = { rateLimits: { primary: { ...primary, usedPercent: 99 } },
    rateLimitsByLimitId: { codex: { primary, secondary }, other: { primary } },
    rateLimitResetCredits: summary };
  const account = { silo: 'one', memberId: 'alice', subject: 'account-1' };
  const reading = { ...account, checkedAt: issued, limits };
  const read = vi.fn().mockReturnValue(reading);
  const grants = await createChatGptGrantsFromFile(config, directory, undefined, read);
  link = grants.link;
  expect(await invoke(status)).toEqual({ status: 'ready' });
  await invoke(await begin());
  expect(read).not.toHaveBeenCalled();
  const connected = { status: 'connected', email };
  const usage = { checkedAt: issued, windows: [primary, secondary],
    manualResets: { availableCount: 3, expiresAt: [issued + 600] } };
  expect(await invoke(status)).toEqual({ ...connected, usage });
  expect(read).toHaveBeenCalledWith(account);
  expect(await invoke(status, 'one', 'bob')).toEqual({ status: 'ready' });
  expect(read).toHaveBeenCalledTimes(1);
  for (const other of [{ memberId: 'bob' }, { silo: 'two' }, { subject: 'other' },
    { checkedAt: issued - 300 }, { checkedAt: issued * 1000 }]) {
    read.mockReturnValueOnce({ ...reading, ...other });
    expect(await invoke(status)).toEqual(connected);
  }
  const unknown = { rateLimits: { primary, secondary: { usedPercent: 7 } } };
  read.mockReturnValueOnce({ ...reading, limits: unknown });
  expect(await invoke(status)).toEqual({ ...connected, usage: { checkedAt: issued, windows: [primary] } });
  const empty = { rateLimits: { limitId: 'other', primary },
    rateLimitResetCredits: { availableCount: 0, credits: null } };
  read.mockReturnValueOnce({ ...reading, limits: empty });
  expect(await invoke(status)).toEqual({ ...connected, usage: { checkedAt: issued,
    windows: [], manualResets: { availableCount: 0, expiresAt: [] } } });
  expect(await invoke(disconnect)).toEqual({ status: 'ready' });
  expect(await invoke(status)).toEqual({ status: 'ready' });
  expect(exchanges).toBe(1);
});

it('keeps the link and valid windows when reset details are invalid or the usage source fails', async () => {
  const warn = vi.spyOn(linkLogger, 'warn').mockImplementation(() => undefined);
  const primary = { windowDurationMins: 300, resetsAt: issued + 500, usedPercent: 50 };
  const credits = [{ status: 'available', resetType: 'codexRateLimits', expiresAt: issued + 200 }];
  const limits = { rateLimits: { primary }, rateLimitResetCredits: { availableCount: 0, credits } };
  const reading = { silo: 'one', memberId: 'alice', subject: 'account-1', checkedAt: issued, limits };
  const read = vi.fn().mockReturnValue(reading);
  const grants = await createChatGptGrantsFromFile(config, directory, undefined, read);
  link = grants.link;
  await invoke(await begin());
  const connected = { status: 'connected', email };
  expect(await invoke(status)).toEqual({ ...connected, usage: { checkedAt: issued, windows: [primary] } });
  read.mockImplementationOnce(() => { throw new Error('hidden account detail'); });
  expect(await invoke(status)).toEqual(connected);
  expect(warn.mock.calls).toEqual([
    [{ operation: 'usage', category: 'unavailable' }, 'ChatGPT link failed'],
  ]);
  expect(exchanges).toBe(1);
});

it('attaches current usage only to an offer for the same silo, member and sign-in', async () => {
  const primary = { windowDurationMins: 300, resetsAt: issued + 500, usedPercent: 100 };
  const limits = { rateLimits: { primary } };
  const snapshot = (account: UsageAccount) => ({ ...account, checkedAt: issued, limits });
  const read = vi.fn(snapshot);
  const respond = vi.fn();
  const grants = await createChatGptGrantsFromFile(config, directory, respond, read);
  link = grants.link;
  await invoke(await begin());
  const model = 'gpt-6.1-sol';
  const offer = () => grants.planAvailability('one', 'alice', model);
  const first = await offer();
  const usage = { checkedAt: issued, windows: [primary] };
  if (!first) throw new Error('Missing first trial');
  const withoutUsage = { offerId: first.offerId, email, tested: false };
  expect(first).toEqual({ ...withoutUsage, usage });
  const original = snapshot(read.mock.calls[0]![0]);
  expect(await grants.planAvailability('one', 'bob', model)).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
  for (const fields of [{ checkedAt: issued - 300 }, { subject: 'other' },
    { silo: 'two' }, { memberId: 'bob' }]) {
    read.mockReturnValueOnce({ ...original, ...fields });
    expect(await offer()).toEqual(withoutUsage);
  }
  read.mockImplementationOnce(() => { throw new Error('Private source unavailable'); });
  expect(await offer()).toEqual(withoutUsage);
  await invoke(await begin());
  read.mockReturnValueOnce(original);
  const replacement = await offer();
  if (!replacement) throw new Error('Missing replacement trial');
  expect(replacement).toEqual({ ...withoutUsage, offerId: replacement.offerId });
  expect(replacement.offerId).not.toEqual(first.offerId);
  expect(respond).not.toHaveBeenCalled();
  expect(exchanges).toBe(2);
});
