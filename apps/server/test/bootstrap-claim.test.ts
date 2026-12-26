/** @file Check the first owner claim, retries and access to the assigned assistant. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as crypto from 'node:crypto';
import { z } from 'zod';
import { encodeSession, type SessionData } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { databases, openfga } from '@opencrane/authz/testing';
import { createEventStore, type EventStore } from '@opencrane/event-store/jetstream';
import { history } from '@opencrane/event-store/event-history';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { appendEvent, manualClock, natsFixture } from '@opencrane/event-store/testing';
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
import { buildServer } from '../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { firstInvitation as invitation } from './support/people/first-owner.ts';

vi.mock('node:crypto', { spy: true });

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const session: SessionData = {
  email: 'alice@example.test', emailVerified: true, sub: 'alice', orgId: 'org-acme',
  roles: [], authTime: 0, exp: 2_000_000_000,
};
let nats: Awaited<ReturnType<typeof natsFixture>>;
let directory: string, path: string, token: string;
let app: ReturnType<typeof buildServer>;
let clock: Date;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'claim-'));
  path = join(directory, 'token.json');
  const generated = spawnSync(process.execPath, ['--experimental-strip-types', resolve('apps/server/src/bootstrap-token.ts')], {
    env: { ...process.env, BOOTSTRAP_TOKEN_FILE: path, SILO_ID: 'test' }, encoding: 'utf8',
  });
  expect(generated.status, generated.stderr).toBe(0);
  token = generated.stdout.trim(); clock = new Date();
  nats = await natsFixture();
  // The process entrypoint uses this same deployment-owned path.
  process.env['BOOTSTRAP_TOKEN_FILE'] = path;
  app = buildServer(config, { membership: { silo: 'test', store: nats.store, now: () => clock } });
});
afterEach(async () => {
  delete process.env['BOOTSTRAP_TOKEN_FILE'];
  await app?.close(); await nats?.close(); await rm(directory, { recursive: true, force: true });
});
function claim(identity = session, presented = token) {
  return app.inject({ method: 'POST', url: '/api/silo/claim', payload: { token: presented, displayName: 'Alice', email: 'alice@example.test' },
    headers: { origin: 'https://app.example.test', cookie: `${config.cookieName}=${encodeSession(config, identity)}` } });
}

// Keep independent examples of the stored event and HTTP replies.
const claimAccepted = 'claimed';
const firstOwnerEvent = 'silo.owner_bootstrapped';
const humanPrincipal = 'human';
const ClaimRole = {
  Admin: 'admin',
  Owner: 'owner',
  Member: 'member',
} as const;
const MemberStatus = {
  Invited: 'invited',
  Joined: 'joined',
} as const;
const claimRefused = 'refused';
const concurrentClaim = 'concurrent_claim';
const existingMembers = 'members_exist';

async function claimFirstOwner()
{
  const response = await claim();
  assert.equal(response.statusCode, 201);
  const receipt = z.json();
  const accepted = receipt.parse(response.json());
  assert.partialDeepStrictEqual(accepted, { status: claimAccepted, memberId: 'bootstrap-owner' });
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream('member-*'))
    rows.push(row);
  assert.equal(rows.length, 1);
  const expectedOwner = {
    type: firstOwnerEvent,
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

function invite(identity: SessionData) {
  const headers = {
    origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, identity)}`,
  };
  return app.inject({ method: 'POST', url: '/api/invitations', headers, payload: invitation });
}

type ApplyingDependency = 'members_projection' | 'openfga' | 'ownership_worker';

async function waitsForClaim(dependency: ApplyingDependency) {
  const dbs = await databases();
  const fga = await openfga();
  const db = pgDb(dbs.queue);
  const feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding);
  const receiptReads = vi.spyOn(auth, 'checkApplied');
  const runner = new ProjectionRunner(db, nats.store, createLogger('claim-invite-test'));
  const waiting = Promise.withResolvers<string>();
  function writeLog(line: string) {
    if (line.includes(`"dependency":"${dependency}"`)) waiting.resolve(dependency);
  }
  try {
    await runner.initialise(members);
    await app.close();
    vi.stubEnv('LOG_LEVEL', 'warn');
    const membership = { silo: 'test', store: nats.store, now: () => clock, db };
    const invitationEmail = { ...membership, binding, feed };
    app = buildServer(config, { membership, invitationEmail, logDestination: { write: writeLog } });
    expect((await claim()).statusCode).toBe(201);
    const owner = await history(nats.store, 'member-bootstrap-owner', 'test');
    await auth.handler.handle(owner[0]!.event, db);
    const seed = ownershipSeedHandler(nats.store);
    if (dependency !== 'members_projection') await runner.run(members);
    if (dependency !== 'ownership_worker') await seed.handle(owner[0]!.event, db);
    if (dependency === 'members_projection') {
      const ownership = await history(nats.store, 'ownership-test', 'test');
      await auth.handler.handle(ownership[0]!.event, db);
    }

    const injection = invite(session);
    const pending = injection.then(invitationStatus);
    expect(await Promise.race([pending, waiting.promise])).toBe(dependency);
    if (dependency === 'openfga') {
      const claim = await history(nats.store, 'member-bootstrap-owner', 'test');
      const ownership = await history(nats.store, 'ownership-test', 'test');
      expect(receiptReads).toHaveBeenCalledWith(claim[0]!.event.id);
      expect(receiptReads).toHaveBeenCalledWith(ownership[0]!.event.id);
    }
    const refused = await invite({ ...session, sub: 'another-account' });
    expect(refused.statusCode).toBe(403);
    expect(await history(nats.store, `member-${invitation.memberId}`, 'test')).toEqual([]);
    if (dependency === 'members_projection') await runner.run(members);
    if (dependency === 'ownership_worker') await seed.handle(owner[0]!.event, db);
    const ownership = await history(nats.store, 'ownership-test', 'test');
    await auth.handler.handle(ownership[0]!.event, db);
    expect(await pending).toBe(200);
    const saved = await history(nats.store, `member-${invitation.memberId}`, 'test');
    expect(saved).toHaveLength(1);
    expect(saved[0]?.event).toMatchObject({
      type: 'member.invited', principal: { kind: 'human', id: 'bootstrap-owner' },
    });
  } finally {
    vi.unstubAllEnvs();
    await feed.close();
    await dbs.close();
    await fga.close();
  }
}

function invitationStatus(response: { statusCode: number }) {
  return response.statusCode;
}

const applyingDependencies: ApplyingDependency[] = ['members_projection', 'ownership_worker', 'openfga'];
it.each(applyingDependencies)('waits for %s before saving the first invitation', waitsForClaim, 60_000);

it.each([
  ['wrong_token', 'wrong', 0],
  ['token_expired', undefined, 86_400_000],
] as const)('refuses %s without an event', async (reason, presented, elapsed) => {
  clock = new Date(clock.getTime() + elapsed);
  const response = await claim(session, presented ?? token);
  expect(response.json()).toEqual({ status: 'refused', reason });
  expect(await nats.store.head()).toBe(0);
});

it('refuses reuse after a restart, including after removal of the bootstrap owner', async () => {
  expect((await claim()).statusCode).toBe(201);
  await nats.stop(); await nats.restart();
  await app.close();
  app = buildServer(config, { membership: { silo: 'test', store: nats.store, now: () => clock } });
  expect((await claim()).json()).toEqual({ status: 'refused', reason: 'token_used' });
  expect((await claim({ ...session, sub: 'bob' })).json()).toEqual({ status: 'refused', reason: 'owner_exists' });
  const { event } = await import('@opencrane/event-store/testing');
  await nats.store.append({ expectedSequence: 1, event: { ...event('remove', 'member-bootstrap-owner', 'member.removed'),
    silo: 'test', data: { memberId: 'bootstrap-owner', removedBy: 'admin' } } });
  expect((await claim()).json()).toEqual({ status: 'refused', reason: 'token_used' });
  expect(await nats.store.head()).toBe(2);
});

it('refuses an existing owner even when that member came through the dev invitation path', async () => {
  const { event } = await import('@opencrane/event-store/testing');
  expect((await nats.store.append({ expectedSequence: 0, event: { ...event('dev-owner', 'member-jente', 'member.joined'),
    silo: 'test', data: { memberId: 'jente', email: 'jente@example.test', displayName: 'Jente', role: 'owner' } } })).status).toBe('appended');
  expect((await claim()).json()).toEqual({ status: 'refused', reason: 'owner_exists' });
  expect(await nats.store.head()).toBe(1);
});

async function preservesExistingMemberIdentity()
{
  const { event } = await import('@opencrane/event-store/testing');
  const dbs = await databases();
  const feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const logger = createLogger('bootstrap-test', { level: 'silent' });
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.store, logger);
  try {
    await runner.initialise(members);
    const adminEvent = {
      ...event('joined-admin', 'member-admin', 'member.joined'),
      silo: 'test',
      data: {
        memberId: 'admin', displayName: 'Admin', email: 'admin@example.test', role: ClaimRole.Admin,
      },
    };
    const adminCommand = { event: adminEvent, expectedSequence: 0 };
    const admin = await nats.store.append(adminCommand);
    assert.equal(admin.status, 'appended');
    const invited = {
      ...event('invite-alice', 'member-alice', 'member.invited'),
      silo: 'test',
      data: {
        memberId: 'alice', invitationId: 'invite-alice', email: 'alice@example.test',
        role: ClaimRole.Member, invitedBy: 'admin',
        invitedIdentity: { issuer: config.issuerUrl, sub: session.sub },
        expiresAt: new Date(clock.getTime() + 60_000).toISOString(),
      },
    };
    const invitation = await nats.store.append({ expectedSequence: 0, event: invited });
    assert.equal(invitation.status, 'appended');

    const joiningSession = { ...session, authTime: Math.floor(clock.getTime() / 1000) };
    const join = {
      method: 'POST' as const,
      url: '/members/join',
      payload: {
        memberId: 'alice', invitationId: 'invite-alice', commandId: 'join-alice', displayName: 'Alice',
      },
      headers: {
        origin: 'https://app.example.test',
        cookie: `${config.cookieName}=${encodeSession(config, joiningSession)}`,
      },
    };
    const joined = await app.inject(join);
    assert.equal(joined.statusCode, 200);

    await runner.run(members);
    await verifyMembership();
    const response = await claim();
    assert.equal(response.statusCode, 409);
    const receipt = z.json();
    const refusal = receipt.parse(response.json());
    assert.deepEqual(refusal, { status: claimRefused, reason: existingMembers });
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
      role: ClaimRole.Admin, status: MemberStatus.Joined,
    };
    const invited = {
      memberId: 'alice', email: 'alice@example.test', displayName: null,
      role: ClaimRole.Member, status: MemberStatus.Invited,
    };
    const joined = {
      memberId: 'alice', email: 'alice@example.test', displayName: 'Alice',
      role: ClaimRole.Member, status: MemberStatus.Joined,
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

it('refuses another organisation even when the dev identity exception allows it to sign in', async () => {
  await app.close();
  const exceptional = { ...config, extraIdentities: [{ issuer: config.issuerUrl, subject: session.sub }] };
  app = buildServer(exceptional, { membership: { silo: 'test', store: nats.store, now: () => clock } });
  expect((await claim({ ...session, orgId: 'elsewhere' })).json()).toEqual({ status: 'refused', reason: 'wrong_organisation' });
  expect(await nats.store.head()).toBe(0);
});

it('allows exactly one winner across two HTTP servers racing the same token', async () => {
  const other = buildServer(config, { membership: { silo: 'test', store: nats.store, now: () => clock } });
  try {
    const responses = await Promise.all([claim(), other.inject({ method: 'POST', url: '/api/silo/claim',
      payload: { token, displayName: 'Bob', email: 'bob@example.test' }, headers: { origin: 'https://app.example.test',
        cookie: `${config.cookieName}=${encodeSession(config, { ...session, sub: 'bob' })}` } })]);
    expect(responses.map(r => r.statusCode).sort()).toEqual([201, 409]);
    expect(await nats.store.head()).toBe(1);
  } finally { await other.close(); }
});

async function refuseConcurrentClaim(sub: string)
{
  const { event } = await import('@opencrane/event-store/testing');
  const reached = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  await app.close();
  const store: Pick<EventStore, 'head' | 'readStream' | 'clock' | 'append'> = {
    head: nats.store.head.bind(nats.store),
    clock: nats.store.clock,
    readStream: nats.store.readStream.bind(nats.store),
    async append(command)
    {
      reached.resolve();
      await resume.promise;
      return nats.store.append(command);
    },
  };
  const membership = { silo: 'test', now: () => clock, store };
  app = buildServer(config, { membership });
  const claimant = { ...session, sub };
  const claiming = Promise.resolve(claim(claimant));
  try
  {
    await reached.promise;
    const expiry = new Date(clock.getTime() + 60_000);
    const invited = await nats.store.append({
      expectedSequence: 0,
      event: {
        ...event('invite-racing-alice', 'member-alice', 'member.invited'),
        silo: 'test',
        data: {
          memberId: 'alice', invitationId: 'invite-alice', email: 'alice@example.test',
          role: ClaimRole.Member, invitedBy: 'admin',
          invitedIdentity: { issuer: config.issuerUrl, sub: session.sub },
          expiresAt: expiry.toISOString(),
        },
      },
    });
    assert.equal(invited.status, 'appended');
    const joined = await nats.store.append({
      expectedSequence: 1,
      event: {
        ...event('join-racing-alice', 'member-alice', 'member.joined'),
        silo: 'test',
        principal: { kind: humanPrincipal, id: session.sub },
        data: {
          memberId: 'alice', invitationId: 'invite-alice', email: 'alice@example.test',
          displayName: 'Alice', role: ClaimRole.Member,
        },
      },
    });
    assert.equal(joined.status, 'appended');
  }
  finally
  {
    resume.resolve();
  }
  const response = await claiming;
  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.json(), { status: claimRefused, reason: concurrentClaim });
  assert.equal(await nats.store.head(), 2);
  const bootstrap: StoredEvent[] = [];
  for await (const row of nats.store.readStream('member-bootstrap-owner'))
    bootstrap.push(row);
  assert.deepEqual(bootstrap, []);
  const retry = await claim();
  assert.deepEqual(retry.json(), { status: claimRefused, reason: existingMembers });
}

it.each(['alice', 'bob'])('refuses a claim by %s when a member binds after the history read',
  refuseConcurrentClaim);

it('limits failed guesses across authenticated identities and allows attempts after one minute', async () => {
  for (let i = 0; i < 5; i++) expect((await claim({ ...session, sub: `guesser-${i}` }, 'wrong')).statusCode).toBe(409);
  const blocked = await claim();
  expect(blocked.statusCode).toBe(429);
  expect(blocked.headers['retry-after']).toBe('60');
  expect(await nats.store.head()).toBe(0);
  clock = new Date(clock.getTime() + 60_000);
  expect((await claim()).statusCode).toBe(201);
});

it.each([undefined, 'https://evil.example.test'])('requires a same-origin authenticated claim (origin: %s)', async origin => {
  const response = await app.inject({ method: 'POST', url: '/api/silo/claim', payload: { token },
    headers: { cookie: `${config.cookieName}=${encodeSession(config, session)}`, ...(origin ? { origin } : {}) } });
  expect(response.statusCode).toBe(403);
  expect(await nats.store.head()).toBe(0);
});
it('requires a session and rejects body authority and invalid contact data', async () => {
  expect((await app.inject({ method: 'POST', url: '/api/silo/claim', payload: { token } })).statusCode).toBe(401);
  for (const extra of [{ role: 'owner' }, { memberId: 'mallory' }, { email: 'invalid' }]) {
    const response = await app.inject({ method: 'POST', url: '/api/silo/claim',
      payload: { token, displayName: 'Alice', email: 'alice@example.test', ...extra }, headers: {
        origin: 'https://app.example.test', cookie: `${config.cookieName}=${encodeSession(config, session)}` } });
    expect(response.statusCode).toBe(400);
  }
  expect(await nats.store.head()).toBe(0);
});

async function seedsAfterAContendedClaim() {
  const response = await claim();
  expect(response.statusCode).toBe(201);
  const silo = 'test';
  const claimed = await history(nats.store, 'member-bootstrap-owner', silo);
  const trigger = claimed[0]?.event;
  expect(trigger?.type).toBe('silo.owner_bootstrapped');
  if (!trigger) {
    throw new Error('Missing owner claim');
  }

  const seedClock = manualClock();
  const store = await createEventStore(nats.connection, seedClock);
  const read = store.readStream.bind(store);
  const append = store.append.bind(store);
  const deadlines: Array<number | undefined> = [];
  async function* scanMembership(...args: Parameters<EventStore['readStream']>) {
    if (args[0] === 'member-*') {
      deadlines.push(args[2]);
      seedClock.advance(6_000);
    }
    yield* read(...args);
  }
  async function saveCompetingWrite(command: Parameters<EventStore['append']>[0]) {
    const teamId = 'other-installation-write';
    const team = { silo, subject: `team-${teamId}`, type: 'team.created',
      data: { teamId, name: 'Installation team', createdBy: 'bootstrap-owner' } };
    await appendEvent(nats.store, team);
    return append(command);
  }
  const reads = vi.spyOn(store, 'readStream');
  reads.mockImplementation(scanMembership);
  const appends = vi.spyOn(store, 'append');
  appends.mockImplementationOnce(saveCompetingWrite);
  function query(): never {
    throw new Error('Unexpected SQL');
  }
  const handler = ownershipSeedHandler(store);
  const noSql = { query };
  const sleep = seedClock.sleep.bind(seedClock);
  function advanceRetryWait(milliseconds: number, signal?: AbortSignal) {
    const wait = sleep(milliseconds, signal);
    if (!signal) {
      seedClock.advance(milliseconds);
    }
    return wait;
  }
  const waits = vi.spyOn(seedClock, 'sleep');
  waits.mockImplementation(advanceRetryWait);
  await handler.handle(trigger, noSql);
  expect(deadlines).toEqual([10_000, 16_000]);
  expect(appends).toHaveBeenCalledTimes(2);
  const seeds = await history(nats.store, 'ownership-test', silo);
  expect(seeds).toHaveLength(1);
  expect(seeds[0]?.event.data).toEqual({ ownerIds: ['bootstrap-owner'] });
}
it('saves ownership in the first token claim delivery after two slow scans and a conflict',
  seedsAfterAContendedClaim);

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
    for await (const row of nats.store.readStream('member-bootstrap-owner')) rows.push(row);
    const trigger = rows[0]!.event;
    await runner.run(members);
    assert.equal(await feed.memberId('test', config.issuerUrl, 'alice'), owner);
    assert.equal(await feed.memberId('test', config.issuerUrl, 'bob'), undefined);
    await runner.rebuild(members);
    assert.equal(await feed.memberId('test', config.issuerUrl, 'alice'), owner);
    const binding = await createStore(fga.apiUrl, 'test');
    const auth = memberAuthorisation(binding);
    await auth.handler.handle(trigger, db);
    const authOwner = await auth.check(owner, 'owner');
    assert.equal(authOwner.allowed, true);
    const authAdmin = await auth.check(owner, 'admin');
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
    for await (const { event } of nats.store.readStream('grant-*')) await auth.handler.handle(event, db);
    for (const model of models) {
      if (model.retired)
        continue;
      const permission = await auth.use('person', owner, 'model', model.id);
      assert.equal(permission.allowed, true);
    }
    const replay = await rebuildMembers(fga.apiUrl, 'test', nats.store, { verifyAgainst: binding });
    const replayOwner = await replay.check(owner, 'owner');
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
  replaysOwnerGrants, 60_000);

it('keeps tokens out of success, refusal, malformed-body and dependency-error logs', async () => {
  const { vi } = await import('vitest');
  vi.stubEnv('LOG_LEVEL', 'info');
  let logs = '';
  await app.close();
  app = buildServer(config, { membership: { silo: 'test', store: nats.store, now: () => clock },
    logDestination: { write: (message: string) => { logs += message; } } });
  try {
    await app.inject({ method: 'POST', url: '/api/silo/claim', payload: `{"token":"${token}"`, headers: {
      'content-type': 'application/json', origin: 'https://app.example.test', cookie: `${config.cookieName}=${encodeSession(config, session)}` } });
    expect(logs).not.toContain(token);
    await claim(session, `${token}wrong`);
    expect(logs).not.toContain(token);
    const { chmod } = await import('node:fs/promises');
    await chmod(path, 0o644);
    expect((await claim()).statusCode).toBe(503);
    expect(logs).not.toContain(token);
    await chmod(path, 0o600);
    await claim();
    expect(logs).not.toContain(token);
    await claim();
    expect(logs).not.toContain(token);
  } finally { vi.unstubAllEnvs(); }
});

it('fails closed on unsafe secret-file permissions or a missing file without writing events', async () => {
  const { chmod, unlink } = await import('node:fs/promises');
  await chmod(path, 0o644);
  expect((await claim()).statusCode).toBe(503);
  await unlink(path);
  expect((await claim()).statusCode).toBe(503);
  expect(await nats.store.head()).toBe(0);
});

it('reports an unavailable event store and admits a safe retry after it recovers', async () => {
  await nats.stop();
  const response = await claim();
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ status: 'unavailable' });
  await nats.restart();
  expect((await claim()).statusCode).toBe(201);
  expect(await nats.store.head()).toBe(1);
}, 45_000);

async function usesConstantTimeTokenComparison(): Promise<void> {
  const compare = vi.mocked(crypto.timingSafeEqual);
  compare.mockClear();
  const response = await claim(session, 'incorrect-token');
  expect(response.json()).toEqual({ status: 'refused', reason: 'wrong_token' });
  expect(compare).toHaveBeenCalledOnce();
  const comparison = compare.mock.calls[0];
  expect(comparison?.[0]).toHaveLength(32);
  expect(comparison?.[1]).toHaveLength(32);
  compare.mockClear();
  expect((await claim()).statusCode).toBe(201);
  expect(compare).toHaveBeenCalledOnce();
}
it('delegates both refused and accepted token comparisons to the constant-time primitive',
  usesConstantTimeTokenComparison);
