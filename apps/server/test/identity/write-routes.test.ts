import Fastify, {
  type FastifyReply, type FastifyRequest, type InjectOptions, type RouteOptions,
} from 'fastify';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { databases, openfga, permissionStore } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { connectMcpCatalogue, pgDb } from '@opencrane/projections-database/postgres';
import { conversationKeys } from '@opencrane/projections-conversations-key-custody';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { registerRoutes } from '../../src/server.ts';
import { minimalWriteBody } from '../support/requests/write-route-body.ts';

interface WriteRoute {
  method: NonNullable<InjectOptions['method']>;
  url: string;
  payload: string;
}

const excludedRoutes = new Set([
  // Leave ending one's own session to the sign-in tests; membership is not required.
  'POST /auth/logout',
  // Leave the first-owner claim to bootstrap tests; it needs the bootstrap token.
  'POST /api/silo/claim',
  // Leave service-token checks to the instance-worker and memory MCP tests.
  'POST /internal/mcp/instances/:instanceId/observations',
  'POST /mcp/memory/server',
  'POST /mcp/memory/server/prepare',
  // Leave live viewing to its service tests: this fixture has no desktop connection.
  'POST /api/conversations/:conversationId/view',
]);
// Keep the earlier session and organisation checks for these routes. Their handlers
// parse bodies before membership but do not publish those schemas through Fastify.
const nonMemberBodyNotProbed = new Set([
  // Allow invited people to join before they have membership.
  'POST /members/join',
  'POST /api/my/tools/:serverId/selection',
  'POST /api/my/tools/:serverId/profiles/:profileId/revoke',
  'POST /api/integrations/:serverId/members/:userId/profiles/:profileId/disable',
  'POST /api/invitations/identity',
]);
// Leave signed-in checks to service tests where the required service is configured.
const serviceNotConfigured = new Set([
  // Leave private-memory keys and dispatch unset in this fixture.
  'POST /api/memory/:scopeId/facts',
  'POST /api/memory/:scopeId/facts/:memoryId/forget',
  'POST /api/memory/:scopeId/facts/:memoryId/correct',
  'POST /api/memory/:scopeId/maintenance/binding',
  // Leave object storage, scanning and the desktop connection unset.
  'POST /api/conversations/:conversationId/files',
  'POST /api/conversations/:conversationId/screenshots',
]);
const readMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const writeRoutes: WriteRoute[] = [];
const app = Fastify();
const authOptions = { expectedOrgId: 'org-test' };
const config = testAuthConfig(authOptions);
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let directory: string;
let catalogue: ReturnType<typeof connectMcpCatalogue>;

function collectWriteRoutes(route: RouteOptions) {
  const methods = Array.isArray(route.method) ? route.method : [route.method];
  for (const registeredMethod of methods) {
    const method: string = registeredMethod;
    if (readMethods.has(method)) {
      // Exclude reads because this test protects routes that can save changes.
      continue;
    }
    // Fail rather than skip a method the request fixture cannot send.
    if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
      throw new Error(`The request fixture cannot send ${method} ${route.url}`);
    }
    // ChatGPT validates the action inside the handler before it looks up the member.
    const body = method === 'POST' && route.url === '/api/me/chatgpt'
      ? { action: 'disconnect' }
      : minimalWriteBody(route.schema?.body);
    const payload = JSON.stringify(body);
    const writeRoute: WriteRoute = { method, url: route.url, payload };
    writeRoutes.push(writeRoute);
  }
}

function missingMember() {
  return Promise.resolve(undefined);
}

function refuseSchemaProbe(_request: FastifyRequest, reply: FastifyReply) {
  return reply.code(401).send({ status: 'refused' });
}

async function start() {
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  directory = await mkdtemp(`${tmpdir()}/write-routes-`);
  catalogue = connectMcpCatalogue(String(dbs.queue.options.connectionString));
  const { binding } = await permissionStore(fga, 'test');
  const memberOptions = {
    silo: 'test', store: nats.store, db: pgDb(dbs.queue), binding,
    feed: { memberId: missingMember },
  };
  const options = {
    membership: memberOptions, groups: memberOptions, memberReads: memberOptions,
    ownership: memberOptions, modelAccess: memberOptions, chat: memberOptions,
    mcpInstances: memberOptions,
    providers: memberOptions, invitationEmail: memberOptions,
    integrations: { ...memberOptions, catalogue },
    onboarding: { ...memberOptions, keys: conversationKeys(directory) },
  };
  app.addHook('onRoute', collectWriteRoutes);
  const schemaProbeOptions = {
    schema: {
      body: {
        type: 'object',
        required: ['commandId'],
        properties: { commandId: { type: 'string', format: 'uuid' } },
        additionalProperties: false,
      },
    },
  };
  app.post('/test/required-body', schemaProbeOptions, refuseSchemaProbe);
  registerRoutes(app, config, options);
  await app.ready();
}
beforeAll(start);

async function close() {
  await app.close();
  await catalogue?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
  if (directory) {
    await rm(directory, { recursive: true, force: true });
  }
}
afterAll(close);

function outsiders() {
  const wrongOrganisationSession = { sub: 'outsider', orgId: 'other-org' };
  const nonMemberSession = { sub: 'outsider', orgId: 'org-test' };
  const wrongOrganisation = sessionCookie(config, wrongOrganisationSession);
  const nonMember = sessionCookie(config, nonMemberSession);
  return [
    { name: 'no session', headers: {} },
    { name: 'another organisation', headers: wrongOrganisation },
    { name: 'signed-in non-member', headers: nonMember },
  ];
}

async function refusesOutsiders() {
  expect(writeRoutes).not.toHaveLength(0);
  const origin = new URL(config.redirectUri).origin;
  const identities = outsiders();
  for (const route of writeRoutes) {
    const routeName = `${route.method} ${route.url}`;
    if (excludedRoutes.has(routeName)) {
      // Keep routes needing other credentials or a desktop out of session checks.
      continue;
    }
    const url = route.url.replace(/:[A-Za-z][A-Za-z0-9_]*/gu, 'a'.repeat(64));
    for (const identity of identities) {
      if (identity.name !== 'no session' && serviceNotConfigured.has(routeName)) {
        // Avoid claiming membership coverage when the required service is unset.
        continue;
      }
      if (identity.name === 'signed-in non-member' && nonMemberBodyNotProbed.has(routeName)) {
        // Keep malformed input from counting as a successful membership check.
        continue;
      }
      const description = `${routeName}: ${identity.name}`;
      const before = await nats.store.head();
      const request: InjectOptions = {
        method: route.method, url, payload: route.payload,
        headers: { ...identity.headers, origin, 'content-type': 'application/json' },
      };
      const response = await app.inject(request);
      expect.soft([401, 403], `${description}: HTTP ${response.statusCode}`)
        .toContain(response.statusCode);
      expect(await nats.store.head(), description).toBe(before);
    }
  }
}
it('refuses outsiders on every session write route without adding events', refusesOutsiders);

async function refusesOAuthOutsiderWithoutService() {
  const session = { sub: 'outsider', orgId: 'org-test' };
  const cookie = sessionCookie(config, session);
  const origin = new URL(config.redirectUri).origin;
  const headers = { ...cookie, origin };
  const urls = [
    `/api/my/tools/${'a'.repeat(64)}/oauth/consent`,
    '/api/my/tools/oauth/completion',
  ];
  for (const url of urls) {
    const before = await nats.store.head();
    const request: InjectOptions = { method: 'POST', url, headers, payload: {} };
    const response = await app.inject(request);
    expect.soft(response.statusCode, url).toBe(403);
    expect.soft(response.json(), url).toEqual({ status: 'refused' });
    expect(await nats.store.head(), url).toBe(before);
  }
}
it('refuses OAuth non-members before checking service availability',
  refusesOAuthOutsiderWithoutService);
