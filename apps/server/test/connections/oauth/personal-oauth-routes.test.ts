import { registerConnectionProfileRevoke } from '../../../src/integrations/profiles/profile-revoke-route.ts';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts-profiles-personal/profile';
import { envelope } from '@opencrane/event-store/model-event';
import { z } from "zod";
import Fastify from 'fastify';
import { createEnvelopeCodec } from '@opencrane/auth/codec';
import { encodeSession } from '@opencrane/auth/session';
import { expect, it, onTestFinished, vi } from 'vitest';
import { sameAttempt } from '../../../src/integrations/personal/personal-oauth-context.ts';
import { registerPersonalOAuthRoutes } from '../../../src/integrations/personal/personal-oauth-routes.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { personalOAuthFixture } from '../../support/connections/personal-oauth.ts';

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const session = { sub: 'signed-in', orgId: 'org-acme', roles: [],
  authTime: 1790856000, exp: 2000000000 };

function matchesThisTab() {
  const input = { serverId: 'outlook', profileId: 'work' };
  const headers = { 'x-opencrane-oauth-server': 'outlook', 'x-opencrane-oauth-profile': 'work' };
  expect(sameAttempt({ method: 'POST', headers: {} }, input)).toBe(false);
  for (const method of ['GET', 'POST']) {
    expect(sameAttempt({ method, headers }, input)).toBe(true);
    const otherServer = { ...headers, 'x-opencrane-oauth-server': 'teams' };
    expect(sameAttempt({ method, headers: otherServer }, input)).toBe(false);
    const otherProfile = { ...headers, 'x-opencrane-oauth-profile': 'personal' };
    expect(sameAttempt({ method, headers: otherProfile }, input)).toBe(false);
  }
}
it('matches the exact sign-in attempt before resuming or showing cancellation', matchesThisTab);

async function refusesUntrustedRoutes() {
  const app = Fastify();
  registerPersonalOAuthRoutes(app, config);
  async function close() {
    await app.close();
  }
  onTestFinished(close);
  const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  const cases = [
    { headers: {}, status: 401 },
    { headers: { cookie, origin: 'https://foreign.example.test' }, status: 403 },
    { headers: { cookie, origin: 'https://app.example.test' }, status: 503 },
  ];
  for (const test of cases) {
    const response = await app.inject({ method: 'POST',
      url: '/api/my/tools/example/oauth/consent', headers: test.headers, payload: {} });
    expect(response.statusCode, response.body).toBe(test.status);
    expect(response.headers['cache-control']).toBe('no-store');
  }
  const callback = await app.inject('/api/my/tools/oauth/callback?code=private-canary');
  expect(callback.statusCode).toBe(401);
  expect(callback.body).not.toContain('private-canary');
  const navigation = await app.inject({ url: '/api/my/tools/oauth/callback?code=private-canary',
    headers: { 'sec-fetch-mode': 'navigate' } });
  expect(navigation.statusCode).toBe(302);
  expect(navigation.headers.location).toBe('/account/tools?signIn=unconfirmed');
  expect(navigation.headers['referrer-policy']).toBe('no-referrer');
  expect(navigation.body).not.toContain('private-canary');
  const head = await app.inject({ method: 'HEAD',
    url: '/api/my/tools/oauth/callback?code=private-canary' });
  expect(head.statusCode).toBe(404);
}
it('checks session and origin before using OAuth dependencies', refusesUntrustedRoutes);

async function connectsWithBrowserConsent(mode: 'normal' | 'lost activation reply') {
  const fixture = await personalOAuthFixture();
  const { app, setup, provider, sessionCookie, headers, callbackUri, options } = fixture;
  registerConnectionProfileRevoke(app, config, options);
  const start = await app.inject({ method: 'POST',
    url: `/api/my/tools/${setup.serverId}/oauth/consent`, headers,
    payload: { profileId: 'oauth', changeRef: 'connect' } });
  expect(start.statusCode, start.body).toBe(200);
  const started = z.object({ consentUrl: z.url(), scopes: z.array(z.string()) }).parse(start.json());
  expect(started.scopes).toEqual(['openid', 'records.read']);
  const consentUrl = new URL(started.consentUrl);
  const consent = await provider.app.inject(consentUrl.pathname + consentUrl.search);
  expect(consent.statusCode, consent.body).toBe(200);
  expect(consent.body).toContain('Allow access');
  const approvalId = /value="([a-f0-9-]+)"/u.exec(consent.body)![1]!;
  const decision = await provider.app.inject({ method: 'POST', url: '/decision',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ approvalId, decision: 'allow' }).toString() });
  const callbackUrl = new URL(decision.headers.location!);
  const handoffCookie = String(start.headers['set-cookie']).split(';')[0];
  const callbackHeaders = { cookie: `${sessionCookie}; ${handoffCookie}` };
  const beforeForgery = await setup.nats.store.head();
  const origin = 'https://app.example.test';
  const url = '/api/my/tools/oauth/completion';
  const wrongTab = { ...callbackHeaders, origin,
    'x-opencrane-oauth-server': setup.serverId, 'x-opencrane-oauth-profile': 'unrelated' };
  const check = await app.inject({ url, headers: wrongTab });
  expect(check.statusCode).toBe(412);
  for (const identity of [wrongTab, { ...callbackHeaders, origin }]) {
    const resume = await app.inject({ method: 'POST', url, headers: identity, payload: {} });
    expect(resume.statusCode).toBe(412);
    expect(resume.json()).toEqual({ status: 'unknown' });
    expect(await setup.nats.store.head()).toBe(beforeForgery);
  }
  for (const field of ['state', 'iss']) {
    const forged = new URL(callbackUrl);
    const forgedValue = field === 'state' ? 'x'.repeat(43) : 'https://forged.example.test/';
    forged.searchParams.set(field, forgedValue);
    const refused = await app.inject({ url: forged.pathname + forged.search,
      headers: callbackHeaders });
    expect(refused.statusCode).toBe(409);
    expect(provider.exchanges()).toBe(0);
    expect(await setup.nats.store.head()).toBe(beforeForgery);
  }
  const changedSession = encodeSession(config, { ...session, authTime: session.authTime + 1 });
  const wrongSessionHeaders = {
    cookie: `${config.cookieName}=${changedSession}; ${handoffCookie}`,
  };
  const wrongSession = await app.inject({ url: callbackUrl.pathname + callbackUrl.search,
    headers: wrongSessionHeaders });
  expect(wrongSession.statusCode).toBe(409);
  expect(provider.exchanges()).toBe(0);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 601_000);
  try {
    const expired = await app.inject({ url: callbackUrl.pathname + callbackUrl.search,
      headers: callbackHeaders });
    expect(expired.statusCode).toBe(409);
    expect(provider.exchanges()).toBe(0);
  } finally {
    clock.mockRestore();
  }
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  let replyLost = false;
  async function append(command: Parameters<typeof originalAppend>[0]) {
    const result = await originalAppend(command);
    const event = command.event;
    if (mode === 'lost activation reply' && !replyLost && typeof event === 'object' &&
        event !== null && 'type' in event && event.type === 'connection.created') {
      replyLost = true;
      throw new Error('Synthetic lost activation reply');
    }
    return result;
  }
  const appendSpy = vi.spyOn(setup.nats.store, 'append').mockImplementation(append);
  function restoreAppend() { appendSpy.mockRestore(); }
  onTestFinished(restoreAppend);
  const completed = await app.inject({ url: callbackUrl.pathname + callbackUrl.search,
    headers: callbackHeaders });
  if (mode === 'normal') {
    expect(completed.statusCode, completed.body).toBe(302);
    expect(completed.headers.location).toContain('/account/tools');
  } else {
    expect(completed.statusCode, completed.body).toBe(409);
    expect(replyLost).toBe(true);
    const recovered = await app.inject({ method: 'POST', url: '/api/my/tools/oauth/completion',
      headers: { ...callbackHeaders, origin: 'https://app.example.test',
        'x-opencrane-oauth-server': setup.serverId, 'x-opencrane-oauth-profile': 'oauth' },
      payload: {} });
    expect(recovered.statusCode, recovered.body).toBe(200);
    expect(recovered.json()).toMatchObject({ status: 'connected' });
  }
  const status = await app.inject({ url: '/api/my/tools/oauth/completion',
    headers: callbackHeaders });
  expect(status.statusCode, status.body).toBe(200);
  expect(status.json()).toMatchObject({ status: 'connected', profileId: 'oauth' });
  const replayed = await app.inject({ url: callbackUrl.pathname + callbackUrl.search,
    headers: callbackHeaders });
  expect(replayed.statusCode).toBe(409);
  expect(provider.exchanges()).toBe(1);
  const metadata = await readOwnConnectionProfile(setup.nats.store, setup.binding, 'alice',
    { serverId: setup.serverId, profileId: 'oauth' });
  expect(metadata).toMatchObject({ status: 'verified', accountLabel: 'local-account' });
  const cancelledStart = await app.inject({ method: 'POST',
    url: `/api/my/tools/${setup.serverId}/oauth/consent`, headers,
    payload: { profileId: 'cancelled', changeRef: 'cancel' } });
  const cancelledConsent = z.object({ consentUrl: z.url() }).parse(cancelledStart.json());
  const cancellation = new URL(callbackUri);
  const cancelledParameters = new URL(cancelledConsent.consentUrl).searchParams;
  cancellation.search = new URLSearchParams({ state: cancelledParameters.get('state')!,
    iss: provider.issuer, error: 'access_denied' }).toString();
  const cancelledCookie = String(cancelledStart.headers['set-cookie']).split(';')[0];
  const cancelled = await app.inject({ url: cancellation.pathname + cancellation.search,
    headers: { cookie: `${sessionCookie}; ${cancelledCookie}` } });
  expect(cancelled.statusCode, cancelled.body).toBe(302);
  const cancelledStatusCookie = String(cancelled.headers['set-cookie']).split(';')[0];
  const cancelledStatus = await app.inject({ url: '/api/my/tools/oauth/completion',
    headers: { cookie: `${sessionCookie}; ${cancelledStatusCookie}` } });
  expect(cancelledStatus.json()).toEqual({ status: 'cancelled' });
  const purpose = ['personal-oauth', config.issuerUrl, config.clientId, config.redirectUri];
  const cookieSchema = z.record(z.string(), z.unknown());
  const codec = createEnvelopeCodec(config.cookieSecret, purpose.join('|'), cookieSchema);
  if (!cancelledStatusCookie) {
    throw new Error('Cancellation did not save its handoff cookie');
  }
  const cookieValue = cancelledStatusCookie.slice(cancelledStatusCookie.indexOf('=') + 1);
  const savedHandoff = codec.decode(cookieValue);
  const savedSession = cookieSchema.parse(savedHandoff['session']);
  const beforeMismatch = await setup.nats.store.head();
  for (const field of ['userId', 'siloId']) {
    const wrongIdentity = { ...savedSession, [field]: 'someone-else' };
    const forgedHandoff = { ...savedHandoff, session: wrongIdentity };
    const forgedCookie = `${config.cookieName}-personal-oauth=${codec.encode(forgedHandoff)}`;
    const mismatched = await app.inject({ url: '/api/my/tools/oauth/completion',
      headers: { cookie: `${sessionCookie}; ${forgedCookie}` } });
    expect(mismatched.statusCode, `Mismatched ${field}: ${mismatched.body}`).toBe(409);
    expect(await setup.nats.store.head()).toBe(beforeMismatch);
  }
  const wrongSiloApp = Fastify();
  async function closeWrongSiloApp() {
    await wrongSiloApp.close();
  }
  onTestFinished(closeWrongSiloApp);
  const wrongSiloOptions = { ...options, silo: 'another-silo' };
  registerPersonalOAuthRoutes(wrongSiloApp, config, wrongSiloOptions);
  const wrongSilo = await wrongSiloApp.inject({ url: '/api/my/tools/oauth/completion',
    headers: { cookie: `${sessionCookie}; ${cancelledStatusCookie}` } });
  expect(wrongSilo.statusCode, wrongSilo.body).toBe(403);
  expect(await setup.nats.store.head()).toBe(beforeMismatch);
  const malformedCompletion = await app.inject({ method: 'POST',
    url: '/api/my/tools/oauth/completion',
    headers: { cookie: `${sessionCookie}; ${cancelledStatusCookie}`,
      origin: 'https://app.example.test' }, payload: { ownerId: 'someone-else' } });
  expect(malformedCompletion.statusCode).toBe(400);

  expect(provider.exchanges()).toBe(1);
  const revoked = await app.inject({ method: 'POST',
    url: `/api/my/tools/${setup.serverId}/profiles/oauth/revoke`, headers,
    payload: { changeRef: 'revoke', expectedSequence: metadata!.profileRevision } });
  expect(revoked.statusCode, revoked.body).toBe(200);
  expect(revoked.json()).toMatchObject({ status: 'revoked' });
  const afterRevoke = await app.inject({ url: '/api/my/tools/oauth/completion',
    headers: callbackHeaders });
  expect(afterRevoke.json()).toEqual({ status: 'unknown' });
  const removed = envelope('test', 'member-alice', 'member.removed',
    { memberId: 'alice', removedBy: 'admin' });
  await setup.nats.seed([removed]);
  const removedCompletion = await app.inject({ url: '/api/my/tools/oauth/completion',
    headers: { cookie: `${sessionCookie}; ${cancelledStatusCookie}` } });
  expect(removedCompletion.statusCode).toBe(403);



}
it.each(['normal', 'lost activation reply'] as const)(
  'connects with %s and checks completion without another exchange',
  connectsWithBrowserConsent, 120_000);
