import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { joinInputSchema } from '@opencrane/people/join';
import { encodeSession } from '@opencrane/auth';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createStore, memberAuthorisation } from '@opencrane/authz';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, natsFixture } from '@opencrane/event-store/testing';
import { history } from '@opencrane/event-store';
import { createLogger } from '@opencrane/observability';
import type { Query } from '@opencrane/projections';
import { members, pgDb, ProjectionRunner } from '@opencrane/projections';
import { buildServer } from '../../../../src/server.ts';
import { testAuthConfig } from '../../../support/test-auth-config.ts';


export const config = testAuthConfig({ expectedOrgId: 'org-acme',
  extraIdentities: [{ issuer: 'https://idp.example.test', subject: 'admin' }] });
export let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
export let dbs: Awaited<ReturnType<typeof databases>>;
export let binding: Awaited<ReturnType<typeof createStore>>;
export let app: ReturnType<typeof buildServer>;
export const email = 'person@example.test';
export const memberId = randomUUID();
export let clock = new Date('2026-10-01T12:00:00Z');
function now() {
  return clock;
}
export const input = { commandId: 'invite-person', memberId, email,
  expectedSequence: 0, role: 'member', personalAssistant: 'none' };

async function services() {
  fga = await openfga();
  dbs = await databases();
}
beforeAll(services, 120_000);
async function closeServices() {
  await dbs?.close();
  await fga?.close();
}
afterAll(closeServices);
export function resolveMember(_silo: string, _issuer: string, sub: string) {
  return Promise.resolve(sub);
}
export function server(db: Query = pgDb(dbs.queue)) {
  const options = { silo: 'acme', store: nats.store, binding, db, now,
    feed: { memberId: resolveMember } };
  const membership = { silo: 'acme', store: nats.store, db: pgDb(dbs.queue), now };
  return buildServer(config, { invitationEmail: options, membership, audit: options,
    memberReads: options });
}
interface FixtureAppendOptions {
  subject: string;
  type: string;
  data: EventPayload;
  apply?: boolean;
  principal?: NonNullable<EventEnvelope['principal']>;
}

export async function appendAndProject(
  { subject, type, data, apply = false, principal }: FixtureAppendOptions,
) {
  const { event: record, sequence } = await appendEvent(nats.store, {
    id: randomUUID(), subject, type, silo: 'acme', data, ...(principal && { principal }),
  });
  await members.apply(pgDb(dbs.queue), record, sequence);
  if (apply) {
    await memberAuthorisation(binding).handler.handle(record, pgDb(dbs.queue));
  }
}
async function fixture() {
  clock = new Date('2026-10-01T12:00:00Z');
  await members.drop(pgDb(dbs.queue));
  await members.create(pgDb(dbs.queue));
  nats = await natsFixture();
  binding = await createStore(fga.apiUrl, 'acme');
  for (const role of ['owner', 'admin', 'member']) {
    const identity = { issuer: config.issuerUrl, sub: role };
    const principal = { kind: 'human' as const, id: role };
    const data = { memberId: role, displayName: role, email: `${role}@example.test`, role, identity,
      invitationId: `original-invite-${role}` };
    const joined = { subject: `member-${role}`, type: 'member.joined', data, principal, apply: true };
    await appendAndProject(joined);
  }
  await prepareAcceptanceProjection();
  app = server();
}
beforeEach(fixture);
async function closeFixture() {
  vi.restoreAllMocks();
  await app?.close();
  await nats?.close();
}
afterEach(closeFixture);
/** Include the deliberately missing assistant choice and extra fields sent by older clients. */
type InvitationExample = Omit<typeof input, 'personalAssistant' | 'memberId'> & {
  memberId: string;
  personalAssistant?: string | undefined;
  invitedBy?: string;
};
type JoinInput = ReturnType<typeof joinInputSchema.parse>;

export function request(method: 'GET' | 'POST', payload: InvitationExample = input,
  sub = 'admin', orgId = 'org-acme', origin = 'https://app.example.test') {
  const session = { sub, orgId, roles: ['owner'], authTime: 1790856000, exp: 2000000000 };
  const headers = { origin, 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  let url = '/api/invitations';
  if (method === 'GET') url += `/${memberId}/changes/${input.commandId}`;
  const options = { method, url, headers };
  if (method === 'GET') return app.inject(options);
  return app.inject({ ...options, payload: JSON.stringify(payload) });
}
export function records() {
  return history(nats.store, `member-${memberId}`, 'acme');
}

/** Set the time observed by both the HTTP route and the test checking the saved change. */
export function setInvitationTime(value: Date)
{
  clock = value;
}

/** Make the next request and teardown use the server opened after a simulated restart. */
export function useInvitationServer(next: ReturnType<typeof buildServer>)
{
  app = next;
}

export const invalidBodies = [
  { ...input, role: 'owner' }, { ...input, personalAssistant: undefined },
  { ...input, personalAssistant: 'maybe' }, { ...input, invitedBy: 'owner' },
  { ...input, email: 'K@example.test' }, { ...input, commandId: 'x'.repeat(201) },
  { ...input, email: ' '.repeat(1024) + email },
];

export async function prepareAcceptanceProjection() {
  await members.drop(pgDb(dbs.queue));
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader, createLogger('test'));
  await runner.initialise(members);
  await dbs.queue.query("UPDATE projection_checkpoints SET sequence = 0 WHERE name = 'members'");
  await dbs.queue.query("DELETE FROM projection_events WHERE projection = 'members'");
  await runner.run(members);
  return runner;
}

export function acceptInvitation(payload: JoinInput) {
  const identity = { sub: 'person', orgId: 'org-acme', roles: [], email,
    emailVerified: true, authTime: clock.getTime() / 1000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test', 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, identity)}` };
  const options = { method: 'POST' as const, url: '/members/join', headers,
    payload: JSON.stringify(payload) };
  return app.inject(options);
}

export function changeRead(sub = 'admin', orgId = 'org-acme', commandId = input.commandId) {
  const session = { sub, orgId, roles: ['owner'], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const url = `/api/invitations/${memberId}/command-changes/${commandId}`;
  const options = { method: 'GET' as const, url, headers };
  return app.inject(options);
}

export function expireMemberCounts() {
  // Expire only the global position used for the optional totals.
  const head = nats.store.head.bind(nats.store);
  function position(subject?: string, deadline?: number) {
    if (subject === undefined) {
      return head(undefined, performance.now() - 1);
    }
    return head(subject, deadline);
  }
  return vi.spyOn(nats.store, 'head').mockImplementation(position);
}
