import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { localOAuthSubject } from './support/oauth-provider.ts';
import { personalOAuthFixture } from './support/personal-oauth.ts';

type Fixture = Awaited<ReturnType<typeof personalOAuthFixture>>;
const consentSchema = z.object({ consentUrl: z.url(), scopes: z.array(z.string()) });

async function startConsent(fixture: Fixture, cookie: string) {
  const command = { profileId: randomUUID(), changeRef: randomUUID() };
  const response = await fixture.app.inject({ method: 'POST',
    url: `/api/my/tools/${fixture.setup.serverId}/oauth/consent`,
    headers: { ...fixture.headers, cookie }, payload: command });
  expect(response.statusCode, response.body).toBe(200);
  const consent = consentSchema.parse(response.json());
  expect(consent.scopes).toEqual(['openid', 'records.read']);
  const handoff = String(response.headers['set-cookie']).split(';')[0];
  return { ...consent, profileId: command.profileId,
    cookie: `${fixture.sessionCookie}; ${handoff}` };
}

async function providerDecision(fixture: Fixture, consentUrl: string,
  decision: 'cancel' | 'allow') {
  const url = new URL(consentUrl);
  const review = await fixture.provider.app.inject(url.pathname + url.search);
  expect(review.statusCode, review.body).toBe(200);
  const approvalId = /value="([a-f0-9-]+)"/u.exec(review.body)![1]!;
  const response = await fixture.provider.app.inject({ method: 'POST', url: '/decision',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ approvalId, decision }).toString() });
  expect(response.statusCode, response.body).toBe(302);
  const callback = new URL(response.headers.location!);
  return callback.pathname + callback.search;
}

async function consentAfterCancellation(fixture: Fixture) {
  const { app, setup, headers, sessionCookie, provider } = fixture;
  const beforeRefusal = await setup.nats.store.head();
  const refused = await app.inject({ method: 'POST',
    url: `/api/my/tools/${setup.serverId}/oauth/consent`, headers,
    payload: { profileId: '', changeRef: randomUUID() } });
  expect(refused.statusCode).toBe(400);
  expect(await setup.nats.store.head()).toBe(beforeRefusal);
  const first = await startConsent(fixture, sessionCookie);
  const reloaded = await app.inject({ url: '/api/my/tools/oauth/completion',
    headers: { cookie: first.cookie } });
  expect(reloaded.statusCode, reloaded.body).toBe(200);
  expect(reloaded.json()).toEqual({ status: 'unknown' });
  const cancellationUrl = await providerDecision(fixture, first.consentUrl, 'cancel');
  const cancelled = await app.inject({ url: cancellationUrl, headers: { cookie: first.cookie } });
  expect(cancelled.statusCode, cancelled.body).toBe(302);
  const cancelledHandoff = String(cancelled.headers['set-cookie']).split(';')[0];
  const cancelledCookie = `${sessionCookie}; ${cancelledHandoff}`;
  const cancellationStatus = await app.inject({ url: '/api/my/tools/oauth/completion',
    headers: { cookie: cancelledCookie } });
  expect(cancellationStatus.json()).toEqual({ status: 'cancelled' });
  expect(provider.exchanges()).toBe(0);
  const second = await startConsent(fixture, cancelledCookie);
  expect(second.consentUrl).not.toBe(first.consentUrl);
  const callbackUrl = await providerDecision(fixture, second.consentUrl, 'allow');
  const completed = await app.inject({ url: callbackUrl, headers: { cookie: second.cookie } });
  return { fixture, completed, cookie: second.cookie, profileId: second.profileId };
}

async function cancelThenAllow() {
  const fixture = await personalOAuthFixture();
  const result = await consentAfterCancellation(fixture);
  const { completed, cookie, profileId } = result;
  const { app, setup, provider } = fixture;
  expect(completed.statusCode, completed.body).toBe(302);
  expect(completed.headers.location).toBe(`/account/tools?serverId=${setup.serverId}`);
  const status = await app.inject({ url: '/api/my/tools/oauth/completion',
    headers: { cookie } });
  expect(status.statusCode, status.body).toBe(200);
  expect(status.json()).toEqual({ status: 'connected', serverId: setup.serverId,
    profileId });
  expect(provider.exchanges()).toBe(1);
}
it('completes new consent after a refused start, scope review, reload and provider cancellation',
  cancelThenAllow, 120_000);

async function classifiesCallbackRefusal() {
  const fixture = await personalOAuthFixture();
  const consent = await startConsent(fixture, fixture.sessionCookie);
  const callback = new URL(await providerDecision(fixture, consent.consentUrl, 'allow'),
    fixture.callbackUri);
  const originalState = callback.searchParams.get('state');
  const code = callback.searchParams.get('code');
  callback.searchParams.set('state', 'x'.repeat(43));
  const beforeRefusal = await fixture.setup.nats.store.head();
  const refused = await fixture.app.inject({ url: callback.pathname + callback.search,
    headers: { cookie: consent.cookie } });
  expect(refused.statusCode).toBe(409);
  expect(refused.json()).toEqual({ status: 'unknown' });
  expect(await fixture.setup.nats.store.head()).toBe(beforeRefusal);
  expect(fixture.provider.exchanges()).toBe(0);
  const logged = fixture.logs.join('');
  expect(logged).toContain('oauth_state_mismatch');
  expect(logged).not.toContain('unclassified');
  for (const privateValue of [originalState, code, consent.cookie, 'x'.repeat(43)]) {
    expect(privateValue).toBeTruthy();
    expect(logged).not.toContain(privateValue!);
    expect(refused.body).not.toContain(privateValue!);
  }
}
it('classifies the callback refusal while keeping callback values and cookies private',
  classifiesCallbackRefusal, 120_000);

async function refusesCredentialOverlap() {
  const accessToken = `${localOAuthSubject}-${randomUUID()}`;
  const fixture = await personalOAuthFixture(accessToken);
  const { completed, cookie } = await consentAfterCancellation(fixture);
  expect(completed.statusCode, completed.body).toBe(409);
  expect(completed.json()).toEqual({ status: 'unknown' });
  expect(fixture.provider.exchanges()).toBe(1);
  expect(fixture.logs.join('')).toContain('oauth_identity_unavailable');
  const status = await fixture.app.inject({ url: '/api/my/tools/oauth/completion',
    headers: { cookie } });
  expect(status.statusCode).toBe(200);
  expect(status.json()).toEqual({ status: 'unknown' });
  const logs = fixture.logs.join('');
  expect(logs).not.toContain(accessToken);
}
it('refuses a fixture key copied in part into the public identity after cancel then allow',
  refusesCredentialOverlap, 120_000);
