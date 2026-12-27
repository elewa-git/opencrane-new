/** @file Run invitation and history checks against real Server routes and disposable stores. */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz-fixture';
import { history } from '@opencrane/event-store/event-history';
import { appendEvent, natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemberRole } from '@opencrane/events-people-membership';
import { createLogger } from '@opencrane/observability';
import type { joinInputSchema } from '@opencrane/people-invitations/join';
import type { Query } from '@opencrane/projections/db';
import { members } from '@opencrane/projections-people-members';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { buildServer } from '../../../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { MemberRecord } from '../../wire/membership.ts';

const organisation = 'org-acme';
const administrator = 'admin';
const siteOrigin = 'https://app.example.test';
const methods = { Read: 'GET', Write: 'POST' } as const;

/** Sign requests for the test organisation and its administrator. */
export const config = testAuthConfig({ expectedOrgId: organisation,
  extraIdentities: [{ issuer: 'https://idp.example.test', subject: administrator }] });

/** Hold an isolated event store for the current example. */
export let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;

/** Share the disposable PostgreSQL service for this suite. */
export let dbs: Awaited<ReturnType<typeof databases>>;

/** Check each request against the current example’s OpenFGA store. */
export let binding: Awaited<ReturnType<typeof createStore>>;

/** Send requests through the Server instance that teardown will close. */
export let app: ReturnType<typeof buildServer>;

/** Identify the invitee independently of the signed-in caller. */
export const email = 'person@example.test';

/** Use a different target from the members who already have an account. */
export const memberId = randomUUID();

/** Supply the time seen by invitation expiry and refusal checks. */
export let clock = new Date('2026-10-01T12:00:00Z');

/** Read the time again so a test can advance the clock between requests. */
function now()
{
  return clock;
}

/** Start with a valid request that creates a member without an assistant. */
export const input = { commandId: 'invite-person', memberId, email,
  expectedSequence: 0, role: MemberRole.Member, personalAssistant: 'none' };

/** Start one permission service and database for the suite. */
async function services()
{
  fga = await openfga();
  dbs = await databases();
}
beforeAll(services, 120_000);

/** Release the shared databases and permission service when the suite ends. */
async function closeServices()
{
  await dbs?.close();
  await fga?.close();
}
afterAll(closeServices);

/** Use each test identity’s subject as the corresponding member ID. */
export function resolveMember(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

/** Wire the real invitation, membership and audit routes to the test stores. */
export function server(db: Query = pgDb(dbs.queue))
{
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

/** Save one event, update the directory and optionally apply its permission change. */
export async function appendAndProject(
  { subject, type, data, apply = false, principal }: FixtureAppendOptions,
)
{
  const { event: record, sequence } = await appendEvent(nats.store, {
    id: randomUUID(), subject, type, silo: 'acme', data, ...(principal && { principal }),
  });
  await members.apply(pgDb(dbs.queue), record, sequence);
  if (apply) {
    const authority = memberAuthorisation(binding);
    await authority.handler.handle(record, pgDb(dbs.queue));
  }
}

/** Rebuild the member projection and seed each role in a fresh silo before the test. */
async function fixture()
{
  clock = new Date('2026-10-01T12:00:00Z');
  await members.drop(pgDb(dbs.queue));
  await members.create(pgDb(dbs.queue));
  nats = await natsFixture();
  binding = await createStore(fga.apiUrl, 'acme');
  for (const role of Object.values(MemberRole)) {
    const identity = { issuer: config.issuerUrl, sub: role };
    const principal = { kind: PrincipalKind.Human, id: role };
    const data = { memberId: role, displayName: role, email: `${role}@example.test`, role, identity,
      invitationId: `original-invite-${role}` };
    const joined = { subject: `member-${role}`, type: MemberRecord.Joined, data, principal, apply: true };
    await appendAndProject(joined);
  }
  await prepareAcceptanceProjection();
  app = server();
}
beforeEach(fixture);

/** Close the active server and the isolated event store, including after a failed test. */
async function closeFixture()
{
  vi.restoreAllMocks();
  await app?.close();
  await nats?.close();
}
afterEach(closeFixture);
/** Include the deliberately missing assistant choice and extra fields sent by older clients. */
type InvitationExample = {
  commandId: string;
  email: string;
  expectedSequence: number;
  role: typeof MemberRole[keyof typeof MemberRole];
  memberId: string;
  personalAssistant?: string | undefined;
  invitedBy?: string;
};
type JoinInput = ReturnType<typeof joinInputSchema.parse>;

/** Send an invitation or read its command status with the selected account and origin. */
export function request(method: typeof methods[keyof typeof methods], payload: InvitationExample = input,
  sub = administrator, orgId = organisation, origin = siteOrigin)
{
  const session = { sub, orgId, roles: [MemberRole.Owner], authTime: 1790856000, exp: 2000000000 };
  const headers = { origin, 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  let url = '/api/invitations';
  if (method === methods.Read)
    url += `/${memberId}/changes/${input.commandId}`;
  const options = { method, url, headers };
  if (method === methods.Read)
    return app.inject(options);
  return app.inject({ ...options, payload: JSON.stringify(payload) });
}

/** Read the invitee’s stream to check what a request actually wrote. */
export function records()
{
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

/** Keep malformed submissions independent of the route validator. */
export const invalidBodies = [
  { ...input, role: MemberRole.Owner }, { ...input, personalAssistant: undefined },
  { ...input, personalAssistant: 'maybe' }, { ...input, invitedBy: 'owner' },
  { ...input, email: 'K@example.test' }, { ...input, commandId: 'x'.repeat(201) },
  { ...input, email: ' '.repeat(1024) + email },
];

/** Replay membership from the beginning before exercising invitation acceptance. */
export async function prepareAcceptanceProjection()
{
  await members.drop(pgDb(dbs.queue));
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader, createLogger('test'));
  await runner.initialise(members);
  await dbs.queue.query("UPDATE projection_checkpoints SET sequence = 0 WHERE name = 'members'");
  await dbs.queue.query("DELETE FROM projection_events WHERE projection = 'members'");
  await runner.run(members);
  return runner;
}

/** Submit an acceptance through the same server that issued the invitation. */
export function acceptInvitation(payload: JoinInput)
{
  const identity = { sub: 'person', orgId: 'org-acme', roles: [], email,
    emailVerified: true, authTime: clock.getTime() / 1000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test', 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, identity)}` };
  const options = { method: 'POST' as const, url: '/members/join', headers,
    payload: JSON.stringify(payload) };
  return app.inject(options);
}

/** Read the recorded outcome of an invitation command for the given caller. */
export function changeRead(sub = administrator, orgId = organisation, commandId = input.commandId)
{
  const session = { sub, orgId, roles: [MemberRole.Owner], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const url = `/api/invitations/${memberId}/command-changes/${commandId}`;
  const options = { method: 'GET' as const, url, headers };
  return app.inject(options);
}

/** Make only the optional directory count exceed its deadline. */
export function expireMemberCounts()
{
  // Expire only the global position used for the optional totals.
  const head = nats.store.head.bind(nats.store);
  /** Expire a global lookup while leaving member lookups on the original deadline. */
  function position(subject?: string, deadline?: number)
  {
    if (subject === undefined) {
      return head(undefined, performance.now() - 1);
    }
    return head(subject, deadline);
  }
  const read = vi.spyOn(nats.store, 'head');
  return read.mockImplementation(position);
}
