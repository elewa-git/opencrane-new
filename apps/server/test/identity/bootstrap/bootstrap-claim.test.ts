/** @file Check the first owner claim, retries and access to the assigned assistant. */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as crypto from 'node:crypto';

import type { LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession, type SessionData } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { databases, openfga } from '@opencrane/authz/testing';
import { createEventStore, type EventStore } from '@opencrane/event-store/jetstream';
import { history } from '@opencrane/event-store/event-history';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { appendEvent, event, manualClock, natsFixture } from '@opencrane/event-store/testing';
import { lifecycleHandlers } from '@opencrane/computers-lifecycle';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { modelGrantHandler } from '@opencrane/models/model-grants';
import { models } from '@opencrane/models-pricing';
import { ownershipSeedHandler } from '@opencrane/people/ownership/state';
import { createLogger } from '@opencrane/observability';
import { connectMemberFeed, pgDb } from '@opencrane/projections/postgres';
import { members } from '@opencrane/projections/members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { siloClaimReplySchema } from '@opencrane/protocol-identity-sessions';

import { buildServer } from '../../../src/server.ts';
import { MemberRecord, MemberReply } from '../../people/wire/membership.ts';
import { firstInvitation as invitation } from '../../support/people/first-owner.ts';

vi.mock('node:crypto', { spy: true });

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const session: SessionData = {
  email: 'alice@example.test', emailVerified: true, sub: 'alice', orgId: 'org-acme',
  roles: [], authTime: 0, exp: 2_000_000_000,
};
let nats: Awaited<ReturnType<typeof natsFixture>>;
let directory: string;
let path: string;
let token: string;
let app: ReturnType<typeof buildServer>;
let clock: Date;

// Keep HTTP expectations independent of the values the route uses.
const claimAccepted = 'claimed';
const humanPrincipal = 'human';
const ClaimRole = {
  Admin: 'admin',
  Owner: 'owner',
  Member: 'member',
} as const;
const Refusal = {
  Concurrent: 'concurrent_claim',
  ExistingMembers: 'members_exist',
  UsedToken: 'token_used',
  ExistingOwner: 'owner_exists',
  WrongOrganisation: 'wrong_organisation',
  WrongToken: 'wrong_token',
  ExpiredToken: 'token_expired',
} as const;
type Refusal = typeof Refusal[keyof typeof Refusal];
const claimUrl = '/api/silo/claim';
const memberSubjects = 'member-*';
const minuteMs = 60_000;
const tokenLifetimeMs = 86_400_000;
const projectionTimeoutMs = 60_000;
const restartTimeoutMs = 45_000;
const ownerReceipt = siloClaimReplySchema.extend({ memberId: z.string() });
const failureReceipt = siloClaimReplySchema.strict();

/** Fix membership checks to the time chosen by the test. */
function now()
{
  return clock;
}

/** Run the installation command to issue a real token before serving requests. */
async function startClaimServer()
{
  const temporaryPath = join(tmpdir(), 'claim-');
  directory = await mkdtemp(temporaryPath);
  path = join(directory, 'token.json');
  const args = ['--experimental-strip-types', resolve('apps/server/src/bootstrap-token.ts')];
  const env = { ...process.env, BOOTSTRAP_TOKEN_FILE: path, SILO_ID: 'test' };
  const generated = spawnSync(process.execPath, args, { env, encoding: 'utf8' });
  assert.equal(generated.status, 0, generated.stderr);
  token = generated.stdout.trim();
  clock = new Date();
  nats = await natsFixture();
  process.env['BOOTSTRAP_TOKEN_FILE'] = path;
  app = buildServer(config, { membership: { silo: 'test', store: nats.store, now } });
}

/** Remove the installation secret and stop each service before the next claim. */
async function closeClaimServer()
{
  delete process.env['BOOTSTRAP_TOKEN_FILE'];
  await app?.close();
  await nats?.close();
  await rm(directory, { recursive: true, force: true });
}

beforeEach(startClaimServer);
afterEach(closeClaimServer);

/** Sign the session as the real login route would for this account. */
function cookie(identity: SessionData)
{
  return `${config.cookieName}=${encodeSession(config, identity)}`;
}

/** Include a matching origin on authenticated requests unless the test omits it. */
function claimHeaders(identity: SessionData)
{
  return { origin: 'https://app.example.test', cookie: cookie(identity) };
}

/** Submit a claim to the current installation with the chosen identity and token. */
function claim(identity = session, presented = token)
{
  const payload = { token: presented, displayName: 'Alice', email: 'alice@example.test' };
  const headers = claimHeaders(identity);
  return app.inject({ method: 'POST', url: claimUrl, payload, headers });
}

/** Check that a refusal carries only the status and the expected reason. */
function checkRefusal(response: LightMyRequestResponse, reason: Refusal)
{
  const refusal = failureReceipt.parse(response.json());
  assert.deepEqual(refusal, { status: MemberReply.Refused, reason });
}

/** Require the saved event before replaying it through a handler. */
function firstEvent(records: StoredEvent[])
{
  const first = records[0];
  assert.ok(first);
  return first.event;
}

/** Confirm that a single saved claim grants ownership without storing the token. */
async function claimFirstOwner()
{
  const response = await claim();
  assert.equal(response.statusCode, 201);
  const accepted = ownerReceipt.parse(response.json());
  assert.partialDeepStrictEqual(accepted, { status: claimAccepted, memberId: 'bootstrap-owner' });
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(memberSubjects))
    rows.push(row);
  assert.equal(rows.length, 1);
  const expectedOwner = {
    type: MemberRecord.Bootstrapped,
    subject: 'member-bootstrap-owner',
    silo: 'test',
    principal: { kind: humanPrincipal, id: 'alice' },
    data: {
      memberId: 'bootstrap-owner',
      role: ClaimRole.Owner,
      identity: { issuer: config.issuerUrl, sub: 'alice' },
    },
  };
  assert.partialDeepStrictEqual(rows[0]?.event, expectedOwner);
  const historyText = JSON.stringify(rows);
  assert.equal(historyText.includes(token), false);
}

it('claims the first owner with one durable event and no token in history',
  claimFirstOwner);

/** Invite the first guest as the caller whose session is being tested. */
function invite(identity: SessionData)
{
  const headers = claimHeaders(identity);
  return app.inject({ method: 'POST', url: '/api/invitations', headers, payload: invitation });
}

const ApplyingDependency = {
  Members: 'members_projection',
  AccessStore: 'openfga',
  Ownership: 'ownership_worker',
} as const;
type ApplyingDependency = typeof ApplyingDependency[keyof typeof ApplyingDependency];

/** Hold the invitation until every service has applied the first owner claim. */
async function waitsForClaim(dependency: ApplyingDependency)
{
  const dbs = await databases();
  const fga = await openfga();
  const db = pgDb(dbs.queue);
  const feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding);
  const receiptReads = vi.spyOn(auth, 'checkApplied');
  const runner = new ProjectionRunner(db, nats.store, createLogger('claim-invite-test'));
  const waiting = Promise.withResolvers<string>();

  /** Detect the dependency that is delaying the first invitation. */
  function writeLog(line: string)
  {
    if (line.includes(`"dependency":"${dependency}"`))
      waiting.resolve(dependency);
  }
  try {
    await runner.initialise(members);
    await app.close();
    vi.stubEnv('LOG_LEVEL', 'warn');
    const membership = { silo: 'test', store: nats.store, now, db };
    const invitationEmail = { ...membership, binding, feed };
    app = buildServer(config, { membership, invitationEmail, logDestination: { write: writeLog } });
    assert.equal((await claim()).statusCode, 201);
    const owner = await history(nats.store, 'member-bootstrap-owner', 'test');
    await auth.handler.handle(firstEvent(owner), db);
    const seed = ownershipSeedHandler(nats.store);
    if (dependency !== ApplyingDependency.Members)
      await runner.run(members);
    if (dependency !== ApplyingDependency.Ownership)
      await seed.handle(firstEvent(owner), db);
    if (dependency === ApplyingDependency.Members) {
      const ownership = await history(nats.store, 'ownership-test', 'test');
      await auth.handler.handle(firstEvent(ownership), db);
    }

    const injection = invite(session);
    const pending = injection.then(responseStatus);
    assert.equal(await Promise.race([pending, waiting.promise]), dependency);
    if (dependency === ApplyingDependency.AccessStore) {
      const savedClaim = await history(nats.store, 'member-bootstrap-owner', 'test');
      const ownership = await history(nats.store, 'ownership-test', 'test');
      const receiptReadsCheck = expect(receiptReads);
      receiptReadsCheck.toHaveBeenCalledWith(firstEvent(savedClaim).id);
      receiptReadsCheck.toHaveBeenCalledWith(firstEvent(ownership).id);
    }
    const refused = await invite({ ...session, sub: 'another-account' });
    assert.equal(refused.statusCode, 403);
    const attempts = await history(nats.store, `member-${invitation.memberId}`, 'test');
    assert.deepEqual(attempts, []);
    if (dependency === ApplyingDependency.Members)
      await runner.run(members);
    if (dependency === ApplyingDependency.Ownership)
      await seed.handle(firstEvent(owner), db);
    const ownership = await history(nats.store, 'ownership-test', 'test');
    await auth.handler.handle(firstEvent(ownership), db);
    assert.equal(await pending, 200);
    const saved = await history(nats.store, `member-${invitation.memberId}`, 'test');
    assert.equal(saved.length, 1);
    const eventCheck = expect(saved[0]?.event);
    eventCheck.toMatchObject({
      type: MemberRecord.Invited, principal: { kind: humanPrincipal, id: 'bootstrap-owner' },
    });
  } finally {
    vi.unstubAllEnvs();
    await feed.close();
    await dbs.close();
    await fga.close();
  }
}

/** Read the HTTP result without consuming the body. */
function responseStatus(response: LightMyRequestResponse)
{
  return response.statusCode;
}

const applyingDependencies = [
  ApplyingDependency.Members,
  ApplyingDependency.Ownership,
  ApplyingDependency.AccessStore,
];
it.each(applyingDependencies)('waits for %s before saving the first invitation',
  waitsForClaim, projectionTimeoutMs);

/** Reject a guessed or expired token without leaving an event. */
async function refuseInvalidToken(reason: Refusal, presented: string | undefined, elapsed: number)
{
  clock = new Date(clock.getTime() + elapsed);
  const response = await claim(session, presented ?? token);
  checkRefusal(response, reason);
  assert.equal(await nats.store.head(), 0);
}

it.each([
  [Refusal.WrongToken, 'wrong', 0],
  [Refusal.ExpiredToken, undefined, tokenLifetimeMs],
] as const)('refuses %s without an event', refuseInvalidToken);

/** Keep the spent token invalid after restart and removal of the first owner. */
async function refuseReusedToken()
{
  assert.equal((await claim()).statusCode, 201);
  await nats.stop();
  await nats.restart();
  await app.close();
  app = buildServer(config, { membership: { silo: 'test', store: nats.store, now } });
  checkRefusal(await claim(), Refusal.UsedToken);
  const otherClaim = await claim({ ...session, sub: 'bob' });
  checkRefusal(otherClaim, Refusal.ExistingOwner);
  const removed = {
    ...event('remove', 'member-bootstrap-owner', MemberRecord.Removed),
    silo: 'test',
    data: { memberId: 'bootstrap-owner', removedBy: 'admin' },
  };
  await nats.store.append({ expectedSequence: 1, event: removed });
  checkRefusal(await claim(), Refusal.UsedToken);
  assert.equal(await nats.store.head(), 2);
}

it('refuses reuse after a restart, including after removal of the bootstrap owner',
  refuseReusedToken);

/** Prevent an installation claim from replacing an invited owner. */
async function refuseDevOwner()
{
  const existing = {
    ...event('dev-owner', 'member-jente', MemberRecord.Joined),
    silo: 'test',
    data: {
      memberId: 'jente',
      email: 'jente@example.test',
      displayName: 'Jente',
      role: ClaimRole.Owner,
    },
  };
  const saved = await nats.store.append({ expectedSequence: 0, event: existing });
  assert.equal(saved.status, MemberReply.Appended);
  checkRefusal(await claim(), Refusal.ExistingOwner);
  assert.equal(await nats.store.head(), 1);
}

it('refuses an existing owner even when that member came through the dev invitation path',
  refuseDevOwner);

/** Check that replay still recognises the existing member after a refusal. */
async function preservesExistingMemberIdentity()
{
  const dbs = await databases();
  const feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const logger = createLogger('bootstrap-test', { level: 'silent' });
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.store, logger);
  try {
    await runner.initialise(members);
    const adminEvent = {
      ...event('joined-admin', 'member-admin', MemberRecord.Joined),
      silo: 'test',
      data: {
        memberId: 'admin', displayName: 'Admin', email: 'admin@example.test', role: ClaimRole.Admin,
      },
    };
    const adminCommand = { event: adminEvent, expectedSequence: 0 };
    const admin = await nats.store.append(adminCommand);
    assert.equal(admin.status, MemberReply.Appended);
    const invited = {
      ...event('invite-alice', 'member-alice', MemberRecord.Invited),
      silo: 'test',
      data: {
        memberId: 'alice', invitationId: 'invite-alice', email: 'alice@example.test',
        role: ClaimRole.Member, invitedBy: 'admin',
        invitedIdentity: { issuer: config.issuerUrl, sub: session.sub },
        expiresAt: new Date(clock.getTime() + minuteMs).toISOString(),
      },
    };
    const invitation = await nats.store.append({ expectedSequence: 0, event: invited });
    assert.equal(invitation.status, MemberReply.Appended);

    const authTime = Math.floor(clock.getTime() / 1000);
    const joiningSession = { ...session, authTime };
    const join = {
      method: 'POST' as const,
      url: '/members/join',
      payload: {
        memberId: 'alice', invitationId: 'invite-alice',
        commandId: 'join-alice', displayName: 'Alice',
      },
      headers: claimHeaders(joiningSession),
    };
    const joined = await app.inject(join);
    assert.equal(joined.statusCode, 200);

    await runner.run(members);
    await verifyMembership();
    const response = await claim();
    assert.equal(response.statusCode, 409);
    checkRefusal(response, Refusal.ExistingMembers);
    assert.equal(await nats.store.head(), 3);
    await runner.run(members);
    await verifyMembership();
    await runner.rebuild(members);
    await verifyMembership();
  } finally {
    await feed.close();
    await dbs.close();
  }

  /** Compare all three feed entries before the claim, after refusal and after a full replay. */
  async function verifyMembership()
  {
    const admin = {
      memberId: 'admin', email: 'admin@example.test', displayName: 'Admin',
      role: ClaimRole.Admin, status: MemberReply.Joined,
    };
    const invited = {
      memberId: 'alice', email: 'alice@example.test', displayName: null,
      role: ClaimRole.Member, status: MemberReply.Invited,
    };
    const joined = {
      memberId: 'alice', email: 'alice@example.test', displayName: 'Alice',
      role: ClaimRole.Member, status: MemberReply.Joined,
    };
    const original = [
      { position: 1, member: admin },
      { position: 2, member: invited },
      { position: 3, member: joined },
    ];
    assert.equal(await feed.memberId('test', config.issuerUrl, session.sub), 'alice');
    assert.deepEqual(await feed.read('test', 0), original);
  }
}

it('refuses an existing non-owner member without changing their identity binding or role',
  preservesExistingMemberIdentity);

/** Keep the development login exception separate from organisation membership. */
async function refuseForeignOrganisation()
{
  await app.close();
  const extraIdentities = [{ issuer: config.issuerUrl, subject: session.sub }];
  const exceptional = { ...config, extraIdentities };
  const membership = { silo: 'test', store: nats.store, now };
  app = buildServer(exceptional, { membership });
  const response = await claim({ ...session, orgId: 'elsewhere' });
  checkRefusal(response, Refusal.WrongOrganisation);
  assert.equal(await nats.store.head(), 0);
}

it('refuses another organisation even when the dev identity exception allows it to sign in',
  refuseForeignOrganisation);

/** Race two Server instances against the same saved token. */
async function raceInstallations()
{
  const other = buildServer(config, { membership: { silo: 'test', store: nats.store, now } });
  try {
    const headers = claimHeaders({ ...session, sub: 'bob' });
    const payload = { token, displayName: 'Bob', email: 'bob@example.test' };
    const request = { method: 'POST' as const, url: claimUrl, payload, headers };
    const responses = await Promise.all([claim(), other.inject(request)]);
    const statuses = responses.map(responseStatus);
    statuses.sort();
    assert.deepEqual(statuses, [201, 409]);
    assert.equal(await nats.store.head(), 1);
  } finally {
    await other.close();
  }
}

it('allows exactly one winner across two HTTP servers racing the same token',
  raceInstallations);

/** Insert a member between the claim history check and the conditional write. */
async function refuseConcurrentClaim(sub: string)
{
  const reached = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  await app.close();
  const store: Pick<EventStore, 'head' | 'readStream' | 'clock' | 'append'> = {
    head: nats.store.head.bind(nats.store),
    clock: nats.store.clock,
    readStream: nats.store.readStream.bind(nats.store),

    /** Pause the claim until the other member has joined. */
    async append(command)
    {
      reached.resolve();
      await resume.promise;
      return nats.store.append(command);
    },
  };
  const membership = { silo: 'test', now, store };
  app = buildServer(config, { membership });
  const claimant = { ...session, sub };
  const claiming = Promise.resolve(claim(claimant));
  try
  {
    await reached.promise;
    const expiry = new Date(clock.getTime() + minuteMs);
    const invited = await nats.store.append({
      expectedSequence: 0,
      event: {
        ...event('invite-racing-alice', 'member-alice', MemberRecord.Invited),
        silo: 'test',
        data: {
          memberId: 'alice', invitationId: 'invite-alice', email: 'alice@example.test',
          role: ClaimRole.Member, invitedBy: 'admin',
          invitedIdentity: { issuer: config.issuerUrl, sub: session.sub },
          expiresAt: expiry.toISOString(),
        },
      },
    });
    assert.equal(invited.status, MemberReply.Appended);
    const joined = await nats.store.append({
      expectedSequence: 1,
      event: {
        ...event('join-racing-alice', 'member-alice', MemberRecord.Joined),
        silo: 'test',
        principal: { kind: humanPrincipal, id: session.sub },
        data: {
          memberId: 'alice', invitationId: 'invite-alice', email: 'alice@example.test',
          displayName: 'Alice', role: ClaimRole.Member,
        },
      },
    });
    assert.equal(joined.status, MemberReply.Appended);
  }
  finally
  {
    resume.resolve();
  }
  const response = await claiming;
  assert.equal(response.statusCode, 409);
  checkRefusal(response, Refusal.Concurrent);
  assert.equal(await nats.store.head(), 2);
  const bootstrap: StoredEvent[] = [];
  for await (const row of nats.store.readStream('member-bootstrap-owner'))
    bootstrap.push(row);
  assert.deepEqual(bootstrap, []);
  const retry = await claim();
  checkRefusal(retry, Refusal.ExistingMembers);
}

it.each(['alice', 'bob'])('refuses a claim by %s when a member binds after the history read',
  refuseConcurrentClaim);

/** Share the guess limit across accounts and release it after one minute. */
async function rateLimitGuesses()
{
  const guessLimit = 5;
  for (let i = 0; i < guessLimit; i++) {
    const failed = await claim({ ...session, sub: `guesser-${i}` }, 'wrong');
    assert.equal(failed.statusCode, 409);
  }
  const blocked = await claim();
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers['retry-after'], '60');
  assert.equal(await nats.store.head(), 0);
  clock = new Date(clock.getTime() + minuteMs);
  assert.equal((await claim()).statusCode, 201);
}

it('limits failed guesses across authenticated identities and allows attempts after one minute',
  rateLimitGuesses);

/** Refuse both absent and unrelated origins before saving a claim. */
async function requireSameOrigin(origin: string | undefined)
{
  const headers = { cookie: cookie(session), ...(origin ? { origin } : {}) };
  const payload = { token };
  const response = await app.inject({ method: 'POST', url: claimUrl, payload, headers });
  assert.equal(response.statusCode, 403);
  assert.equal(await nats.store.head(), 0);
}

const rejectedOrigins = [undefined, 'https://evil.example.test'];
it.each(rejectedOrigins)('requires a same-origin authenticated claim (origin: %s)',
  requireSameOrigin);

/** Require a signed session and reject attempts to set authority in the body. */
async function validateClaimBody()
{
  const request = { method: 'POST' as const, url: claimUrl, payload: { token } };
  const unsigned = await app.inject(request);
  assert.equal(unsigned.statusCode, 401);
  const invalid = [{ role: ClaimRole.Owner }, { memberId: 'mallory' }, { email: 'invalid' }];
  const headers = claimHeaders(session);
  for (const extra of invalid) {
    const payload = { token, displayName: 'Alice', email: 'alice@example.test', ...extra };
    const response = await app.inject({ ...request, payload, headers });
    assert.equal(response.statusCode, 400);
  }
  assert.equal(await nats.store.head(), 0);
}

it('requires a session and rejects body authority and invalid contact data',
  validateClaimBody);

/** Force a competing write between two slow scans of the installation members. */
async function seedsAfterAContendedClaim()
{
  const response = await claim();
  assert.equal(response.statusCode, 201);
  const silo = 'test';
  const claimed = await history(nats.store, 'member-bootstrap-owner', silo);
  const trigger = claimed[0]?.event;
  assert.equal(trigger?.type, MemberRecord.Bootstrapped);
  if (!trigger) {
    throw new Error('Missing owner claim');
  }

  const seedClock = manualClock();
  const store = await createEventStore(nats.connection, seedClock);
  const read = store.readStream.bind(store);
  const append = store.append.bind(store);
  const deadlines: Array<number | undefined> = [];

  /** Record the time limit assigned to each scan and advance the test clock. */
  async function* scanMembership(...args: Parameters<EventStore['readStream']>)
  {
    if (args[0] === memberSubjects) {
      deadlines.push(args[2]);
      seedClock.advance(6_000);
    }
    yield* read(...args);
  }

  /** Save a separate team so the original write must try again. */
  async function saveCompetingWrite(command: Parameters<EventStore['append']>[0])
  {
    const teamId = 'other-installation-write';
    const team = { silo, subject: `team-${teamId}`, type: MemberRecord.GroupCreated,
      data: { teamId, name: 'Installation team', createdBy: 'bootstrap-owner' } };
    await appendEvent(nats.store, team);
    return append(command);
  }
  const reads = vi.spyOn(store, 'readStream');
  reads.mockImplementation(scanMembership);
  const appends = vi.spyOn(store, 'append');
  appends.mockImplementationOnce(saveCompetingWrite);

  /** Reject any attempt to consult a projection during seeding. */
  function query(): never
  {
    throw new Error('Unexpected SQL');
  }
  const handler = ownershipSeedHandler(store);
  const noSql = { query };
  const sleep = seedClock.sleep.bind(seedClock);

  /** Advance the test clock only for the wait between write attempts. */
  function advanceRetryWait(milliseconds: number, signal?: AbortSignal)
  {
    const wait = sleep(milliseconds, signal);
    if (!signal) {
      seedClock.advance(milliseconds);
    }
    return wait;
  }
  const waits = vi.spyOn(seedClock, 'sleep');
  waits.mockImplementation(advanceRetryWait);
  await handler.handle(trigger, noSql);
  assert.deepEqual(deadlines, [10_000, 16_000]);
  assert.equal(appends.mock.calls.length, 2);
  const seeds = await history(nats.store, 'ownership-test', silo);
  assert.equal(seeds.length, 1);
  assert.deepEqual(seeds[0]?.event.data, { ownerIds: ['bootstrap-owner'] });
}

it('saves ownership in the first token claim delivery after two slow scans and a conflict',
  seedsAfterAContendedClaim);

/** Replay the claim and check that each grant is present once. */
async function replaysOwnerGrants()
{
  const dbs = await databases();
  const fga = await openfga();
  const db = pgDb(dbs.queue);
  const feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const logger = createLogger('bootstrap-test', { level: 'silent' });
  const runner = new ProjectionRunner(db, nats.store, logger);
  const owner = 'bootstrap-owner';
  try {
    await runner.initialise(members);
    const response = await claim();
    assert.equal(response.statusCode, 201);
    const rows: StoredEvent[] = [];
    for await (const row of nats.store.readStream('member-bootstrap-owner'))
      rows.push(row);
    const trigger = firstEvent(rows);
    await runner.run(members);
    assert.equal(await feed.memberId('test', config.issuerUrl, 'alice'), owner);
    assert.equal(await feed.memberId('test', config.issuerUrl, 'bob'), undefined);
    await runner.rebuild(members);
    assert.equal(await feed.memberId('test', config.issuerUrl, 'alice'), owner);
    const binding = await createStore(fga.apiUrl, 'test');
    const auth = memberAuthorisation(binding);
    await auth.handler.handle(trigger, db);
    const authOwner = await auth.check(owner, ClaimRole.Owner);
    assert.equal(authOwner.allowed, true);
    const authAdmin = await auth.check(owner, ClaimRole.Admin);
    assert.equal(authAdmin.allowed, true);
    const assistant = lifecycleHandlers(nats.store)[0];
    await assistant.handle(trigger, db);
    await assistant.handle(trigger, db);
    const grants = modelGrantHandler(nats.store);
    await grants.handle(trigger, db);
    await grants.handle(trigger, db);
    const seed = ownershipSeedHandler(nats.store);
    await seed.handle(trigger, db);
    await seed.handle(trigger, db);
    const ownership: StoredEvent[] = [];
    for await (const row of nats.store.readStream('ownership-test')) {
      ownership.push(row);
      await auth.handler.handle(row.event, db);
    }
    assert.equal(ownership.length, 1);
    assert.deepEqual(ownership[0]?.event.data, { ownerIds: [owner] });
    await runner.run(members);
    await runner.rebuild(members);
    assert.equal(await feed.memberId('test', config.issuerUrl, 'alice'), owner);
    const assistants: EventEnvelope[] = [];
    for await (const { event } of nats.store.readStream('assistant-*')) {
      assistants.push(event);
      await auth.handler.handle(event, db);
      await grants.handle(event, db);
    }
    assert.equal(assistants.length, 1);
    const assigned = expect(assistants[0]?.data);
    assigned.toMatchObject({ kind: AssistantKind.Personal, ownerId: owner });
    for await (const { event } of nats.store.readStream('grant-*'))
      await auth.handler.handle(event, db);
    for (const model of models) {
      if (model.retired)
        continue;
      const permission = await auth.use('person', owner, 'model', model.id);
      assert.equal(permission.allowed, true);
    }
    const replay = await rebuildMembers(fga.apiUrl, 'test', nats.store, { verifyAgainst: binding });
    const replayOwner = await replay.check(owner, ClaimRole.Owner);
    assert.equal(replayOwner.allowed, true);
    const budget = new BudgetActor(nats.store, 'test');
    await budget.start(2000, 20000, 'installation-default');
    assert.equal(budget.state.defaultPayingGroupId, 'installation-default');
  } finally {
    await feed.close();
    await dbs.close();
    await fga.close();
  }
}

it('claim reactions seed ownership once and replay identity, IAM, assistant and model grants',
  replaysOwnerGrants, projectionTimeoutMs);

/** Keep the token out of logs on success and every tested failure path. */
async function protectTokenInLogs()
{
  vi.stubEnv('LOG_LEVEL', 'info');
  let logs = '';

  /** Collect exactly what Server emits while processing each request. */
  function write(message: string)
  {
    logs += message;
  }

  await app.close();
  const membership = { silo: 'test', store: nats.store, now };
  app = buildServer(config, { membership, logDestination: { write } });
  try {
    const headers = { ...claimHeaders(session), 'content-type': 'application/json' };
    const payload = `{"token":"${token}"`;
    await app.inject({ method: 'POST', url: claimUrl, payload, headers });
    assert.equal(logs.includes(token), false);
    await claim(session, `${token}wrong`);
    assert.equal(logs.includes(token), false);
    await chmod(path, 0o644);
    assert.equal((await claim()).statusCode, 503);
    assert.equal(logs.includes(token), false);
    await chmod(path, 0o600);
    await claim();
    assert.equal(logs.includes(token), false);
    await claim();
    assert.equal(logs.includes(token), false);
  } finally {
    vi.unstubAllEnvs();
  }
}

it('keeps tokens out of success, refusal, malformed-body and dependency-error logs',
  protectTokenInLogs);

/** Keep files that others can read and missing files from granting ownership. */
async function rejectUnsafeFile()
{
  await chmod(path, 0o644);
  assert.equal((await claim()).statusCode, 503);
  await unlink(path);
  assert.equal((await claim()).statusCode, 503);
  assert.equal(await nats.store.head(), 0);
}

it('fails closed on unsafe secret-file permissions or a missing file without writing events',
  rejectUnsafeFile);

/** Accept a retry only after the event store comes back online. */
async function retryAfterRecovery()
{
  await nats.stop();
  const response = await claim();
  assert.equal(response.statusCode, 503);
  const receipt = failureReceipt.parse(response.json());
  assert.deepEqual(receipt, { status: MemberReply.Unavailable });
  await nats.restart();
  assert.equal((await claim()).statusCode, 201);
  assert.equal(await nats.store.head(), 1);
}

it('reports an unavailable event store and admits a safe retry after it recovers',
  retryAfterRecovery, restartTimeoutMs);

/** Verify that the same comparison primitive handles valid and invalid tokens. */
async function usesConstantTimeTokenComparison(): Promise<void>
{
  const compare = vi.mocked(crypto.timingSafeEqual);
  compare.mockClear();
  const response = await claim(session, 'incorrect-token');
  checkRefusal(response, Refusal.WrongToken);
  assert.equal(compare.mock.calls.length, 1);
  const comparison = compare.mock.calls[0];
  const digestBytes = 32;
  assert.ok(comparison);
  assert.ok(Buffer.isBuffer(comparison[0]));
  assert.ok(Buffer.isBuffer(comparison[1]));
  assert.equal(comparison[0].length, digestBytes);
  assert.equal(comparison[1].length, digestBytes);
  compare.mockClear();
  assert.equal((await claim()).statusCode, 201);
  assert.equal(compare.mock.calls.length, 1);
}

it('delegates both refused and accepted token comparisons to the constant-time primitive',
  usesConstantTimeTokenComparison);
