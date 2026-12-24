import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { memberInvitedDataSchema } from '@opencrane/events-people-membership';
import { databases } from '@opencrane/authz/testing';
import { encodeSession, type SessionData } from '@opencrane/auth';
import { type StoredEvent } from '@opencrane/event-store';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { members, pgDb, ProjectionRunner } from '@opencrane/projections';
import { buildServer } from '../../../../src/server.ts';
import type { joinInputSchema, JoinStore } from '@opencrane/people/join';
import { testAuthConfig } from '../../../support/test-auth-config.ts';


export const config = testAuthConfig({ expectedOrgId: 'org-acme',
  extraIdentities: [{ issuer: 'https://idp.example.test', subject: 'idp-owner' }] });
export let clock = new Date('2026-10-01T12:00:00Z');
export const session: SessionData = {
  email: 'alice@example.test', emailVerified: true,
  sub: 'idp-alice', orgId: 'org-acme', roles: [], authTime: 1790856000, exp: 2000000000,
};
export const input = { memberId: 'alice', invitationId: 'invite-alice', commandId: 'join-alice', displayName: 'Alice' };
export let nats: Awaited<ReturnType<typeof natsFixture>>;
export let app: FastifyInstance;
export let dbs: Awaited<ReturnType<typeof databases>>;
export let runner: ProjectionRunner;

async function openAcceptanceDatabase() {
  dbs = await databases();
}
async function closeAcceptanceDatabase() {
  await dbs?.close();
}
beforeAll(openAcceptanceDatabase, 120_000);
afterAll(closeAcceptanceDatabase);

beforeEach(async () => {
  clock = new Date('2026-10-01T12:00:00Z');
  nats = await natsFixture();
  await seedInviter();
  const db = pgDb(dbs.queue);
  await members.drop(db);
  runner = new ProjectionRunner(db, nats.reader, createLogger('test'));
  await runner.initialise(members);
  await db.query("UPDATE projection_checkpoints SET sequence = 0 WHERE name = 'members'");
  await db.query("DELETE FROM projection_events WHERE projection = 'members'");
  await runner.run(members);
  app = server(nats.store);
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await app.close();
  await nats.close();
});

export function server(store: JoinStore) {
  return buildServer(config, { membership: { silo: 'acme', store, db: pgDb(dbs.queue), now: () => clock } });
}
export function currentTestSession() {
  return { ...session, authTime: Math.floor(clock.getTime() / 1_000) };
}
export function sessionHeaders(identity: SessionData) {
  return {
    'content-type': 'application/json', origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, identity)}`,
  };
}
type AcceptanceCommand = ReturnType<typeof joinInputSchema.parse>;
export type InvitationPatch = Partial<ReturnType<typeof memberInvitedDataSchema.parse>>;

export function accept(body: AcceptanceCommand = input, identity: SessionData = session) {
  const headers = sessionHeaders(identity);
  const payload = JSON.stringify(body);
  const request = { method: 'POST' as const, url: '/members/join', payload, headers };
  return app.inject(request);
}
export function invitation(patch: InvitationPatch = {}, silo = 'acme') {
  return {
    ...event(randomUUID(), 'member-alice', 'member.invited'), silo,
    data: { memberId: 'alice', invitationId: 'invite-alice', email: 'alice@example.test', role: 'admin',
      invitedBy: 'admin', invitedIdentity: { issuer: config.issuerUrl, sub: session.sub },
      expiresAt: '2026-10-02T12:00:00Z', ...patch },
  };
}
export async function invite(patch: InvitationPatch = {}, silo = 'acme') {
  const result = await nats.store.append({ event: invitation(patch, silo), expectedSequence: 0 });
  expect(result.status).toBe('appended');
}
export async function history(memberId = 'alice') {
  const records: StoredEvent[] = [];
  for await (const stored of nats.store.readStream(`member-${memberId}`)) {
    records.push(stored);
  }
  return records;
}

/** Read and write against the same time when an invitation expires during a test. */
export function setAcceptanceTime(value: Date)
{
  clock = value;
}

/** Point requests and teardown at the same server after testing a restart. */
export function useAcceptanceServer(next: FastifyInstance)
{
  app = next;
}


async function seedInviter() {
  const data = {
    memberId: 'admin', displayName: 'Admin', email: 'admin@example.test', role: 'admin',
  };
  const joined = { ...event(randomUUID(), 'member-admin', 'member.joined'), silo: 'acme', data };
  expect((await nats.store.append({ event: joined, expectedSequence: 0 })).status)
    .toBe('appended');
}
