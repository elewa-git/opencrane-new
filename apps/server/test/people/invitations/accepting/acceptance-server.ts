/** @file Share signed invitation acceptance requests and disposable Server fixtures. */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';

import { encodeSession, type SessionData } from '@opencrane/auth/session';
import { databases } from '@opencrane/authz/testing';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { MemberRole } from '@opencrane/events-people-membership';
import { createLogger } from '@opencrane/observability';
import type { JoinStore } from '@opencrane/people/join';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { buildServer } from '../../../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { MemberRecord, MemberReply } from '../../wire/membership.ts';
import type { AcceptanceCommand, InvitationPatch } from './acceptance.types.ts';

const testSilo = 'acme';

/** Recognise the organisation and the identity permitted to issue invitations. */
export const config = testAuthConfig({ expectedOrgId: 'org-acme',
  extraIdentities: [{ issuer: 'https://idp.example.test', subject: 'idp-owner' }] });

/** Set the time used for the session and the expiry of the invitation. */
export let clock = new Date('2026-10-01T12:00:00Z');

/** Sign requests as the account named on the invitation. */
export const session: SessionData = {
  email: 'alice@example.test', emailVerified: true,
  sub: 'idp-alice', orgId: 'org-acme', roles: [], authTime: 1790856000, exp: 2000000000,
};

/** Ask to accept the invitation without claiming an email address or role. */
export const input = { memberId: 'alice', invitationId: 'invite-alice', commandId: 'join-alice', displayName: 'Alice' };

/** Keep the current test’s event store open across simulated Server restarts. */
export let nats: Awaited<ReturnType<typeof natsFixture>>;

/** Close this Server instance before switching to another store or issuer. */
export let app: FastifyInstance;

/** Share one disposable PostgreSQL database across the acceptance examples. */
export let dbs: Awaited<ReturnType<typeof databases>>;

/** Advance the member directory from the events saved by this test. */
export let runner: ProjectionRunner;

/** Open the database before the suite sends requests. */
async function openAcceptanceDatabase()
{
  dbs = await databases();
}

/** Release the PostgreSQL fixture when the suite finishes. */
async function closeAcceptanceDatabase()
{
  await dbs?.close();
}
beforeAll(openAcceptanceDatabase, 120_000);
afterAll(closeAcceptanceDatabase);

/** Prepare an inviter, an empty directory and a Server for each example. */
async function startAcceptance()
{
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
}
beforeEach(startAcceptance);

/** Undo test doubles, close Server and stop the per-test NATS instance. */
async function closeAcceptance()
{
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await app.close();
  await nats.close();
}
afterEach(closeAcceptance);

/** Use the current test time for every call, even after an expiry or restart. */
export function acceptanceTime()
{
  return clock;
}

/** Bind the acceptance route to the chosen event store and current directory. */
export function server(store: JoinStore)
{
  const membership = { silo: testSilo, store, db: pgDb(dbs.queue), now: acceptanceTime };
  return buildServer(config, { membership });
}

/** Keep the session fresh when a test uses the real time. */
export function currentTestSession()
{
  return { ...session, authTime: Math.floor(clock.getTime() / 1_000) };
}

/** Send the signed identity from the allowed application origin. */
export function sessionHeaders(identity: SessionData)
{
  return {
    'content-type': 'application/json', origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, identity)}`,
  };
}

/** Send the supplied command unchanged, including malformed examples. */
export function accept(body: AcceptanceCommand = input, identity: SessionData = session)
{
  const headers = sessionHeaders(identity);
  const payload = JSON.stringify(body);
  const request = { method: 'POST' as const, url: '/members/join', payload, headers };
  return app.inject(request);
}

/** Build the saved invitation, optionally omitting details a legacy record lacks. */
export function invitation(patch: InvitationPatch = {}, silo = testSilo)
{
  return {
    ...event(randomUUID(), 'member-alice', MemberRecord.Invited), silo,
    data: { memberId: 'alice', invitationId: 'invite-alice', email: 'alice@example.test', role: MemberRole.Admin,
      invitedBy: 'admin', invitedIdentity: { issuer: config.issuerUrl, sub: session.sub },
      expiresAt: '2026-10-02T12:00:00Z', ...patch },
  };
}

/** Append one invitation to the member stream before submitting a command. */
export async function invite(patch: InvitationPatch = {}, silo = testSilo)
{
  const result = await nats.store.append({ event: invitation(patch, silo), expectedSequence: 0 });
  const inviteStatus = expect(result.status);
  inviteStatus.toBe(MemberReply.Appended);
}

/** Read every saved event for a member to check retries and refusals. */
export async function history(memberId = input.memberId)
{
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

/** Grant the inviter an administrator role before accepting the invitation. */
async function seedInviter()
{
  const data = {
    memberId: 'admin', displayName: 'Admin', email: 'admin@example.test', role: MemberRole.Admin,
  };
  const joined = { ...event(randomUUID(), 'member-admin', MemberRecord.Joined), silo: testSilo, data };
  const seedStatus = expect((await nats.store.append({ event: joined, expectedSequence: 0 })).status);
  seedStatus
    .toBe(MemberReply.Appended);
}
