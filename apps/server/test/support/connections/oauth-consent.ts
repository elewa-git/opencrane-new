import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { z } from 'zod';
import type { personalOAuthFixture } from '../personal-oauth.ts';

type Fixture = Awaited<ReturnType<typeof personalOAuthFixture>>;
const consentSchema = z.object({ consentUrl: z.url(), scopes: z.array(z.string()) });

export async function startConsent(fixture: Fixture, cookie: string) {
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

export async function providerDecision(fixture: Fixture, consentUrl: string,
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

