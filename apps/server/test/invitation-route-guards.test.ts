import Fastify from 'fastify';
import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import { encodeSession } from '@opencrane/auth';
import type { Binding } from '@opencrane/authz';
import type { EventStore } from '@opencrane/event-store';
import { natsFixture } from '@opencrane/event-store/testing';
import type { Query } from '@opencrane/projections';
import { invitationActor } from '../src/members/invitation-access.ts';
import { invitationCommand } from '../src/members/invitations.ts';
import { registerInvitations } from '../src/members/invitation-routes.ts';
import type { InvitationEmailOptions } from '../src/members/invitation-email.ts';
import { testAuthConfig } from './support/test-auth-config.ts';

const routeMocks = vi.hoisted(() => ({
  invitationActor: vi.fn(),
  invitationCommand: vi.fn(),
  session: { orgId: 'org-acme', sub: 'owner' },
}));

vi.mock('../src/members/invitation-access.ts', () => ({
  invitationActor: routeMocks.invitationActor,
  InvitationAccessUnavailable: class InvitationAccessUnavailable extends Error {},
}));

vi.mock('../src/members/invitations.ts', () => ({
  invitationCommand: routeMocks.invitationCommand,
  invitationStatus: vi.fn(),
  invitationChange: vi.fn(),
  InvitationConflict: class InvitationConflict extends Error {},
}));

vi.mock('../src/members/routes.ts', async (importOriginal) => {
  const routes = await importOriginal<typeof import('../src/members/routes.ts')>();
  return { ...routes, sessionFor: () => routeMocks.session };
});

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
let app: FastifyInstance | undefined;
let nats: Awaited<ReturnType<typeof natsFixture>> | undefined;

function noRows<Row extends Record<string, unknown>>(): Promise<{ rows: Row[] }> {
  const rows: Row[] = [];
  return Promise.resolve({ rows });
}

function invitationOptions(store: EventStore): InvitationEmailOptions {
  const binding: Binding = {
    apiUrl: 'http://openfga.test',
    storeId: 'store',
    authorizationModelId: 'model',
    silo: 'test',
  };
  const db: Query = { query: noRows };
  function noMember() {
    return Promise.resolve(undefined);
  }
  return {
    silo: 'test',
    store,
    binding,
    feed: { memberId: noMember },
    db,
    now: () => new Date('2026-12-01T12:00:00.000Z'),
  };
}

function requestHeaders() {
  const session = { ...routeMocks.session, roles: [], authTime: 0, exp: 2_000_000_000 };
  return {
    origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, session)}`,
  };
}

function invitationBody() {
  return {
    memberId: '67136e46-5d58-4b94-9519-0348e28c1eee',
    commandId: 'first-invitation',
    email: 'guest@example.test',
    role: 'member',
    expectedSequence: 0,
    personalAssistant: 'none',
  };
}

async function keepsTheTimeoutReplyWhenAccessFinishesLate() {
  nats = await natsFixture();
  app = Fastify();
  registerInvitations(app, config, invitationOptions(nats.store));
  await app.ready();
  const actor = Promise.withResolvers<string>();
  vi.mocked(invitationActor).mockReturnValue(actor.promise);
  vi.mocked(invitationCommand).mockResolvedValue({
    status: 'appended',
    memberId: invitationBody().memberId,
    invitationId: 'saved-invitation',
    sequence: 1,
    createdAt: '2026-12-01T12:00:00.000Z',
    expiresAt: undefined,
  });

  const response = await app.inject({
    method: 'POST',
    url: '/api/invitations',
    headers: requestHeaders(),
    payload: invitationBody(),
  });
  expect(response.statusCode).toBe(503);

  actor.resolve('owner');
  await delay(25);
  expect(invitationCommand).not.toHaveBeenCalled();
}

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.resetAllMocks();
  await nats?.close();
  nats = undefined;
});

it('does not run the invitation command after the timeout reply was sent',
  keepsTheTimeoutReplyWhenAccessFinishesLate, 20_000);
