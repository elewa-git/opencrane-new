/** @file Connect a signed-in member to the local OAuth provider through the real tool routes. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import Fastify, { type FastifyBaseLogger } from 'fastify';
import { onTestFinished } from 'vitest';

import { sha256HexOfJson } from '@opencrane/events/digest';
import { createLogger } from '@opencrane/observability';
import { encodeSession } from '@opencrane/auth';
import type { fixture } from '@opencrane/models/testing';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { registerPersonalOAuthRoutes } from '../../src/integrations/personal-oauth-routes.ts';
import { ActorId } from '../conversations/examples.ts';

/** Identify renewal requests so tests can pause before the provider handles one. */
const refreshGrant = 'refresh_token';

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const session = { sub: 'signed-in', orgId: 'org-acme', roles: [],
  authTime: 1790856000, exp: 2000000000 };

/** Publish a test tool, grant access to Alice and register the authenticated callback. */
export async function personalOAuthFixture(accessToken?: string,
  beforeRefresh?: () => Promise<void>,
  runtime?: Awaited<ReturnType<typeof fixture>>)
{
  const { personalKeyFixture } = await import('./connections/personal-key.ts');
  const { oauthTestCustody } = await import('./connections/oauth-custody.ts');
  const { localOAuthProvider } = await import('./connections/oauth-provider.ts');
  const { remoteFixture } = await import('@opencrane/models/testing/remote-mcp');
  const callbackUri = 'https://app.example.test/api/my/tools/oauth/callback';
  const setup = await personalKeyFixture(runtime);
  const material = accessToken ?? setup.accounts[0].key;
  const provider = await localOAuthProvider(callbackUri, material);
  const storage = await oauthTestCustody();

  /** Release the local provider at the end of the test. */
  async function closeProvider()
  {
    await provider.app.close();
  }
  onTestFinished(closeProvider);
  onTestFinished(storage.close);
  const policy = await setup.publish();
  if (policy.connectionId === null)
    throw new Error('Published OAuth policy has no connection');
  await setup.grant(ActorId.Alice);
  const tools: Record<string, string[]> = {};
  for (const tool of policy.tools) {
    tools[tool.name] = ['records.read'];
  }
  const configuration = { serverId: setup.serverId, connectionId: policy.connectionId,
    endpointDigest: sha256HexOfJson('https://mcp.example.test/mcp'),
    policyRevision: policy.policyRevision,
    issuer: provider.issuer, consentEndpoint: `${provider.issuer}authorize`,
    tokenEndpoint: `${provider.issuer}token`, redirectUri: callbackUri,
    clientId: provider.clientId, protocolScopes: ['openid'], toolScopes: tools,
    identityVerification: { algorithm: 'RS256' as const, publicKey: provider.publicKey } };

  /** Supply the reviewed client and endpoint settings to the callback. */
  function loadConfiguration()
  {
    return Promise.resolve(configuration);
  }

  /** Bind only the expected subject to Alice. */
  function memberId(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub === session.sub ? ActorId.Alice : undefined);
  }

  /** Reject non-binary chunks before passing a form to the provider. */
  async function forward(request: IncomingMessage,
    reply: ServerResponse)
  {
    const chunks: Buffer[] = [];
    const body: AsyncIterable<Buffer | string> = request;
    for await (const chunk of body) {
      if (!Buffer.isBuffer(chunk)) {
        throw new Error('Invalid provider request');
      }
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    const payload = buffer.toString();
    const form = new URLSearchParams(payload);
    if (form.get('grant_type') === refreshGrant) {
      await beforeRefresh?.();
    }
    const response = await provider.app.inject({ method: 'POST', url: '/token',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload });
    reply.writeHead(response.statusCode, { 'content-type': 'application/json' });
    reply.end(response.body);
  }

  /** Start forwarding when the HTTP server accepts a request. */
  function handle(request: IncomingMessage,
    reply: ServerResponse)
  {
    void forward(request, reply);
  }
  const remote = await remoteFixture(false, handle);
  onTestFinished(remote.close);
  const logs: string[] = [];

  /** Keep the emitted warnings available for privacy checks. */
  function write(line: string)
  {
    logs.push(line);
  }
  const loggerOptions = { level: 'warn', destination: { write } };
  const loggerInstance: FastifyBaseLogger = createLogger('personal-oauth-test', loggerOptions);
  const app = Fastify({ loggerInstance });

  /** Close the authenticated routes and release their connections. */
  async function closeApp()
  {
    await app.close();
  }
  onTestFinished(closeApp);
  const options = { silo: 'test', binding: setup.binding, store: setup.nats.store, db: setup.db,
    feed: { memberId }, loadOAuthConfiguration: loadConfiguration,
    personalOAuth: { custody: storage.custody, db: setup.db, network: remote.network } };
  registerPersonalOAuthRoutes(app, config, options);
  const sessionCookie = `${config.cookieName}=${encodeSession(config, session)}`;
  const headers = { cookie: sessionCookie, origin: 'https://app.example.test' };
  return { app, setup, provider, config, session, sessionCookie, headers, callbackUri,
    options, logs, policy };
}
