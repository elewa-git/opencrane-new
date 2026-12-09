import { z } from "zod";
import Fastify from 'fastify';
import { encodeSession } from '@opencrane/auth';
import { expect, it, onTestFinished } from 'vitest';
import { registerPersonalOAuthRoutes } from '../src/integrations/personal-oauth-routes.ts';
import { testAuthConfig } from './support/test-auth-config.ts';

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const session = { sub: 'signed-in', orgId: 'org-acme', roles: [],
  authTime: 1790856000, exp: 2000000000 };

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
}
it('checks session and origin before using OAuth dependencies', refusesUntrustedRoutes);

async function connectsWithBrowserConsent() {
  const { personalKeyFixture } = await import('./support/personal-key.ts');
  const { oauthTestCustody } = await import('../../../libs/models/test/support/oauth-custody.ts');
  const { localOAuthProvider } = await import('../../../libs/models/test/support/oauth-provider.ts');
  const { remoteFixture } = await import('@opencrane/models/testing/remote-mcp');
  const callbackUri = 'https://app.example.test/api/my/tools/oauth/callback';
  const provider = await localOAuthProvider(callbackUri);
  const storage = await oauthTestCustody();
  onTestFinished(provider.app.close.bind(provider.app));
  onTestFinished(storage.close);
  const setup = await personalKeyFixture();
  const policy = await setup.publish();
  await setup.grant('alice');
  const tools: Record<string, string[]> = {};
  for (const tool of policy.tools) tools[tool.name] = ['records.read'];
  const configuration = { serverId: setup.serverId, connectionId: policy.connectionId,
    endpointDigest: policy.record.endpointDigest, policyRevision: policy.policyRevision,
    issuer: provider.issuer, consentEndpoint: `${provider.issuer}authorize`,
    tokenEndpoint: `${provider.issuer}token`, redirectUri: callbackUri,
    clientId: provider.clientId, protocolScopes: ['openid'], toolScopes: tools,
    identityVerification: { algorithm: 'RS256', publicKey: provider.publicKey } };
  function loadConfiguration() { return Promise.resolve(configuration); }
  function memberId(_silo: string, _issuer: string, sub: string) {
    return Promise.resolve(sub === session.sub ? 'alice' : undefined);
  }
  async function forward(request: import('node:http').IncomingMessage,
    reply: import('node:http').ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const response = await provider.app.inject({ method: 'POST', url: '/token',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: Buffer.concat(chunks).toString() });
    reply.writeHead(response.statusCode, { 'content-type': 'application/json' });
    reply.end(response.body);
  }
  function handle(request: import('node:http').IncomingMessage,
    reply: import('node:http').ServerResponse) { void forward(request, reply); }
  const remote = await remoteFixture(false, handle);
  onTestFinished(remote.close);
  const app = Fastify();
  onTestFinished(app.close.bind(app));
  const options = { silo: 'test', binding: setup.binding, store: setup.nats.store, db: setup.db,
    feed: { memberId }, loadOAuthConfiguration: loadConfiguration,
    personalOAuth: { custody: storage.custody, db: setup.db, network: remote.network } };
  registerPersonalOAuthRoutes(app, config, options);
  const sessionCookie = `${config.cookieName}=${encodeSession(config, session)}`;
  const headers = { cookie: sessionCookie, origin: 'https://app.example.test' };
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
  const completed = await app.inject({ url: callbackUrl.pathname + callbackUrl.search,
    headers: callbackHeaders });
  expect(completed.statusCode, completed.body).toBe(302);
  expect(completed.headers.location).toContain('/account/tools');
  const status = await app.inject({ url: '/api/my/tools/oauth/completion',
    headers: callbackHeaders });
  expect(status.statusCode, status.body).toBe(200);
  expect(status.json()).toMatchObject({ status: 'connected', profileId: 'oauth' });
  const replayed = await app.inject({ url: callbackUrl.pathname + callbackUrl.search,
    headers: callbackHeaders });
  expect(replayed.statusCode).toBe(409);
  expect(provider.exchanges()).toBe(1);
}
it('connects after local browser consent and checks completion without another exchange',
  connectsWithBrowserConsent, 120_000);
