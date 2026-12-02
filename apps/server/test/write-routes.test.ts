import Fastify, {
  type FastifyReply, type FastifyRequest, type InjectOptions, type RouteOptions,
} from 'fastify';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing';
import { databases, openfga, permissionStore } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { pgDb } from '@opencrane/projections';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { registerRoutes } from '../src/server.ts';

interface WriteRoute {
  method: NonNullable<InjectOptions['method']>;
  url: string;
}

// Leave sign-in, the first-owner claim and token-authenticated routes to their own tests.
const otherCredentials = new Set([
  'POST /auth/logout',
  'POST /api/silo/claim',
  'POST /internal/mcp/instances/:instanceId/observations',
  'POST /mcp/memory/server',
  'POST /mcp/memory/server/prepare',
]);
const readMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const writeRoutes: WriteRoute[] = [];
const app = Fastify();
const authOptions = { expectedOrgId: 'org-test' };
const config = testAuthConfig(authOptions);
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;

function collectWriteRoutes(route: RouteOptions) {
  const methods = Array.isArray(route.method) ? route.method : [route.method];
  for (const registeredMethod of methods) {
    const method: string = registeredMethod;
    if (readMethods.has(method)) continue;
    // Fail rather than skip a method the request fixture cannot send.
    if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
      throw new Error(`The request fixture cannot send ${method} ${route.url}`);
    }
    const writeRoute: WriteRoute = { method, url: route.url };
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
  const { binding } = await permissionStore(fga, 'test');
  const memberOptions = {
    silo: 'test', store: nats.store, db: pgDb(dbs.queue), binding,
    feed: { memberId: missingMember },
  };
  const options = {
    membership: memberOptions, groups: memberOptions, memberReads: memberOptions,
    ownership: memberOptions, modelAccess: memberOptions, chat: memberOptions,
    mcpInstances: memberOptions,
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
  await dbs?.close();
  await fga?.close();
  await nats?.close();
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
    if (otherCredentials.has(routeName)) continue;
    const url = route.url.replace(/:[A-Za-z][A-Za-z0-9_]*/gu, 'a'.repeat(64));
    for (const identity of identities) {
      const description = `${routeName}: ${identity.name}`;
      const before = await nats.store.head();
      const request: InjectOptions = {
        method: route.method, url, payload: {}, headers: { ...identity.headers, origin },
      };
      const response = await app.inject(request);
      expect.soft([401, 403], `${description}: HTTP ${response.statusCode}`)
        .toContain(response.statusCode);
      expect(await nats.store.head(), description).toBe(before);
    }
  }
}
it('refuses outsiders on every session write route without adding events', refusesOutsiders);
