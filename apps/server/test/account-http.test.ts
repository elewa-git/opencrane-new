/** @file Check a signed-in account against saved identity, membership and onboarding progress. */

import assert from 'node:assert/strict';
import { OpenFgaClient } from '@openfga/sdk';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession, type SessionData } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { serverEvent } from '@opencrane/event-store/server-event';
import { createEventStore, type EventStore } from '@opencrane/event-store/jetstream';
import { natsFixture } from '@opencrane/event-store/testing';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { sha256Hex } from '@opencrane/events-digest';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { memberGroupLimit, accountResponseSchema } from '@opencrane/protocol-people-members';
import { conversationKeys } from '@opencrane/projections/keys';
import { QueryDeadlineExceeded, type Query } from '@opencrane/projections/db';

import { buildServer } from '../src/server.ts';
import {
  AccessRole, ActorId, SharedEvent, MessageField, HttpMethod, AssistantKind,
} from './conversations/examples.ts';
import { AccountExample } from './identity/account/examples.ts';

const config = testAuthConfig({ expectedOrgId: 'org-test' });
const binding = {
  apiUrl: 'http://127.0.0.1:1', storeId: '01JS3Z6Q7ZASR9BZSXBMG1J4BE',
  authorizationModelId: '01JS3Z6R1NEKYHBJZEDH6MJQYN', silo: AccountExample.Silo,
};
type CheckResponse = Awaited<ReturnType<OpenFgaClient['check']>>;
const allowed: CheckResponse = {
  allowed: true,
  $response: {
    data: { allowed: true }, status: 200, statusText: 'OK', headers: {},
    /** Keep account checks independent of the SDK’s HTTP transport. */
    get config(): never
    {
      throw new Error('Account checks must not inspect the transport configuration');
    },
  },
};
const refusalStatus = z.enum([
  AccountExample.Invalid, AccountExample.Refused, AccountExample.Unavailable,
]);
const failure = z.strictObject({ status: refusalStatus });

/** Keep the successful account schema separate from an error with no member details. */
function accountReply(response: LightMyRequestResponse)
{
  if (response.statusCode === 200)
    return accountResponseSchema.parse(response.json());
  return failure.parse(response.json());
}

let nats: Awaited<ReturnType<typeof natsFixture>>;

/** Use the normal store interface while each account test controls its own event history. */
async function startStore()
{
  const options = { provision: false };
  nats = await natsFixture(options);
}
beforeAll(startStore);

let accountStore: EventStore;

/** Keep cached membership reads local to one account history. */
async function freshStore()
{
  accountStore = await createEventStore(nats.connection);
}
beforeEach(freshStore);

/** Close the local test connection after all account reads finish. */
async function stopStore()
{
  await nats?.close();
}
afterAll(stopStore);

const privateKeyId = 'key:' + 'a'.repeat(64);
const defaultSession: SessionData = {
  sub: 'alice-account', orgId: 'org-test', roles: [AccessRole.Owner], name: 'Alice at SSO',
  email: 'alice-sso@example.test', emailVerified: true, idToken: 'private-id-token',
  authTime: 1, exp: 2_000_000_000,
};

let app: ReturnType<typeof buildServer> | undefined;

/** Close the last HTTP application and restore the identity and clock checks for the next case. */
async function close()
{
  await app?.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
}
afterEach(close);

/** Keep the account’s stream reads observable and fail on any attempted write. */
function accountHistory()
{
  const rows = new Map<string, StoredEvent[]>();
  let sequence = 0;

  /** Append a local member, group or onboarding record at the next position. */
  function save(subject: string, type: string, data: EventPayload)
  {
    sequence += 1;
    const id = type === AccountExample.WelcomeStarted ? AccountExample.WelcomeId : 'event-' + sequence;
    const event = serverEvent({
      id, commandId: 'command-' + sequence, subject, type, silo: AccountExample.Silo,
      data, principal: { kind: MessageField.Human, id: ActorId.Alice },
    });
    if (type === SharedEvent.AssistantCreated) {
      event.source = 'opencrane-lifecycle';
      event.principal = { kind: AccountExample.System, id: 'computer-lifecycle' };
    }
    rows.set(subject, [...(rows.get(subject) ?? []), { sequence, event }]);
    return event.id;
  }

  /** Return the requested stream or ordered group history for the test account. */
  function savedRows(subject: string)
  {
    if (subject !== AccountExample.EveryTeam)
      return rows.get(subject) ?? [];
    const events: StoredEvent[] = [];
    for (const [key, stream] of rows) {
      if (key.startsWith('team-'))
        events.push(...stream);
    }

    /** Compare the saved positions of two group records. */
    function byPosition(first: StoredEvent, second: StoredEvent)
    {
      return first.sequence - second.sequence;
    }
    return events.sort(byPosition);
  }

  /** Return only the requested range of a member or group stream. */
  async function* read(subject: string, from = 1, _deadline?: number, _includeCloses?: boolean,
    through = Infinity)
  {
    await Promise.resolve();
    for (const row of savedRows(subject)) {
      if (row.sequence >= from && row.sequence <= through)
        yield row;
    }
  }

  /** Report the latest saved event of the selected authority stream. */
  function position(subject?: string)
  {
    if (!subject)
      throw new Error('An account must not request the global position');
    const saved = savedRows(subject);
    return Promise.resolve(saved.at(-1)?.sequence ?? 0);
  }

  /** Reject any attempt by the account route to change saved state. */
  function append(): never
  {
    throw new Error('Account attempted a write');
  }
  const readStream = vi.spyOn(accountStore, 'readStream');
  readStream.mockImplementation(read);
  const head = vi.spyOn(accountStore, 'head');
  head.mockImplementation(position);
  const appendSpy = vi.spyOn(accountStore, 'append');
  appendSpy.mockImplementation(append);

  /** Record the current position whenever the projected groups are refreshed. */
  function currentPosition()
  {
    return sequence;
  }
  return { save, store: accountStore, read, readStream, appendSpy, currentPosition };
}

/** Prepare the event history, group view and browser login used for one account read. */
function fixture(silo: string = AccountExample.Silo, auth = config, withOnboarding = true)
{
  const { save, store, read, readStream, appendSpy, currentPosition } = accountHistory();

  /** Include the projection position even when no groups have been saved. */
  function projectedRows(groups: string[], through = currentPosition())
  {
    /** Associate an eligible group with the current projection position. */
    function candidate(groupId: string)
    {
      return { sequence: through, group_id: groupId };
    }
    if (!groups.length)
      return [{ sequence: through, group_id: null }];
    return groups.map(candidate);
  }

  /** Fail any database request that escaped the test’s group projection. */
  function unexpectedQuery(): never
  {
    throw new Error('Unexpected account query');
  }
  const db: Query = { query: unexpectedQuery };
  const query = vi.spyOn(db, 'query');

  /** Serve the latest empty list until a test projects a group. */
  function emptyGroups()
  {
    return Promise.resolve({ rows: projectedRows([]) });
  }
  query.mockImplementation(emptyGroups);

  /** Select the group list and the position it covers. */
  function project(groups: string[], through = currentPosition())
  {
    query.mockResolvedValue({ rows: projectedRows(groups, through) });
  }
  const members = new Map([['alice-account', ActorId.Alice], ['bob-account', ActorId.Bob]]);

  /** Resolve the saved identity in the selected organisation only. */
  function memberId(requestedSilo: string, issuer: string, subject: string)
  {
    assert.equal(requestedSilo, AccountExample.Silo);
    assert.equal(issuer, auth.issuerUrl);
    return Promise.resolve(members.get(subject));
  }
  const permission = vi.spyOn(OpenFgaClient.prototype, 'check');
  permission.mockResolvedValue(allowed);
  const chat = { silo, store, binding, db, feed: { memberId } };
  const keys = conversationKeys('/nonexistent/account-test-keys');
  const options = withOnboarding ? { chat, onboarding: { ...chat, keys } } : { chat };
  const logs: string[] = [];

  /** Capture diagnostic output for privacy assertions. */
  function write(message: string)
  {
    logs.push(message);
  }
  const server = buildServer(auth, { ...options, logDestination: { write } });
  app = server;

  /** Send a signed request and check that it neither caches nor saves account data. */
  async function request(changes: Partial<SessionData> = {}, url: string = AccountExample.AccountPath,
    issuer = auth)
  {
    const session = { ...defaultSession, ...changes };
    const cookie = encodeSession(issuer, session);
    const response = await server.inject({ url, cookies: { [auth.cookieName]: cookie } });
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(appendSpy.mock.calls.length, 0);
    return response;
  }
  return { save, request, permission, query, readStream, read, server, project, members, logs };
}
type Fixture = ReturnType<typeof fixture>;

/** Admit one member with an optional request for a personal assistant. */
function join(setup: Fixture, memberId: string,
  personalAssistant?: typeof AccountExample.None | typeof AccountExample.Provision,
  subject = memberId + '-account')
{
  return setup.save('member-' + memberId, SharedEvent.MemberJoined, {
    memberId, role: AccessRole.Member, email: memberId + '-invited@example.test',
    displayName: memberId + '-invited', ...(personalAssistant ? { personalAssistant } : {}),
    identity: { issuer: config.issuerUrl, sub: subject },
  });
}

/** Associate the caller with a local or synchronised group. */
function group(setup: Fixture, teamId: string, name: string,
  membershipSource?: typeof AccountExample.Local | typeof AccountExample.Directory)
{
  const subject = 'team-' + teamId;
  setup.save(subject, 'team.created', { teamId, name, createdBy: AccessRole.Owner });
  setup.save(subject, 'team.member_added', {
    teamId, memberId: ActorId.Alice, addedBy: AccessRole.Owner,
      ...(membershipSource ? { membershipSource } : {}),
  });
}

/** Record the owner of the personal assistant under test. */
function assign(setup: Fixture, memberId: string = ActorId.Alice, ownerId = memberId)
{
  const assistantId = personalAssistantId(AccountExample.Silo, memberId);
  setup.save('assistant-' + assistantId, SharedEvent.AssistantCreated,
    { assistantId, kind: AssistantKind.Personal, ownerId });
}

/** Save encrypted answers without disclosing them through the account route. */
function survey(setup: Fixture, steps: number, first = 1)
{
  const encrypted = Buffer.from('private-survey-and-persona');
  const ciphertext = encrypted.toString('base64');
  const digest = sha256Hex(encrypted);
  for (let step = first; step <= steps; step += 1) {
    setup.save('personal-alice', 'onboarding.survey_step_saved', {
      schemaVersion: 1, generation: 1, memberId: ActorId.Alice, step, ciphertext,
      ciphertextDigest: digest, keyId: privateKeyId,
    });
  }
  return { ciphertext, digest };
}

it('returns verified own identity, saved role and only own current group facts', async function ownAccount()
{
  const setup = fixture();
  join(setup, ActorId.Alice, AccountExample.None);
  join(setup, ActorId.Bob);
  setup.save(AccountExample.MemberStream, SharedEvent.MemberRoleChanged,
    { memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
      changedBy: AccessRole.Owner });
  group(setup, AccountExample.Local, 'Colleagues');
  group(setup, 'synced', 'Directory group', AccountExample.Directory);
  group(setup, 'removed', 'Former group');
  setup.save('team-removed', 'team.member_removed',
    { teamId: 'removed', memberId: ActorId.Alice, removedBy: AccessRole.Owner });
  setup.project([AccountExample.Local, 'synced', 'removed']);
  const response = await setup.request();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(accountReply(response), {
    name: 'Alice at SSO', email: 'alice-sso@example.test', provider: 'Single sign-on',
    role: AccessRole.Admin, groups: [
      { name: 'Colleagues', membershipSource: AccountExample.Local },
      { name: 'Directory group', membershipSource: AccountExample.Directory },
    ],
    assistant: 'not_requested', next: 'survey',
  });
  const callerSchema = z.tuple([z.string(), z.string()]);
  const caller = callerSchema.parse(setup.query.mock.calls[0]?.[1]?.slice(0, 2));
  assert.deepEqual(caller, [AccountExample.Silo, ActorId.Alice]);
  assert.equal(setup.permission.mock.calls.length, 1);
  assert.ok(!response.body.includes('private-id-token'));
  assert.ok(!response.body.includes('alice-invited'));
});

it('reports current ownership and never fills missing or unverified identity from admission',
  async function noIdentityGuess()
  {
    const auth = { ...config, providerLabel: 'Work sign-in' };
    const setup = fixture(AccountExample.Silo, auth);
    join(setup, ActorId.Alice);
    setup.save(AccountExample.Owners, 'ownership.seeded', { ownerIds: [ActorId.Alice] });
    const withoutClaims = await setup.request({ name: undefined, email: undefined });
    assert.equal(withoutClaims.statusCode, 200);
    const withoutClaimsReply = expect(accountReply(withoutClaims));
    withoutClaimsReply.toMatchObject({
      name: null, email: null, provider: 'Work sign-in', role: AccessRole.Owner, assistant: 'provisioning',
    });
    const unverified = await setup.request({ emailVerified: false });
    assert.equal(unverified.statusCode, 200);
    const unverifiedReply = expect(accountReply(unverified));
    unverifiedReply.toMatchObject({ email: null, name: 'Alice at SSO' });
  });

it('refuses expired, wrong issuer, wrong organisation, missing and removed membership',
  async function refusedSessions()
  {
    const setup = fixture();
    join(setup, ActorId.Alice);
    const expired = await setup.request({ exp: 1 });
    assert.equal(expired.statusCode, 401);
    const wrongIssuer = testAuthConfig({ ...config, issuerUrl: 'https://other.example.test' });
    assert.equal((await setup.request({}, AccountExample.AccountPath, wrongIssuer)).statusCode, 401);
    assert.equal((await setup.request({ orgId: 'another-org' })).statusCode, 403);
    assert.equal((await setup.request({ sub: 'not-admitted' })).statusCode, 403);
    assert.equal(setup.query.mock.calls.length, 0);
    setup.save(AccountExample.MemberStream, 'member.removed', { memberId: ActorId.Alice,
      removedBy: AccessRole.Owner });
    const removed = await setup.request();
    assert.equal(removed.statusCode, 403);
    assert.deepEqual(accountReply(removed), { status: AccountExample.Refused });
  });

it('refuses access when the deployment silo does not match the permissions binding',
  async function wrongSilo()
  {
    const setup = fixture('foreign');
    join(setup, ActorId.Alice);
    const response = await setup.request();
    assert.equal(response.statusCode, 403);
    assert.deepEqual(accountReply(response), { status: AccountExample.Refused });
    assert.equal(setup.permission.mock.calls.length, 0);
  });

it('does not accept another person or authority in the query, including for owners',
  async function foreignAccount()
  {
    const setup = fixture();
    join(setup, ActorId.Alice);
    join(setup, ActorId.Bob, AccountExample.None);
    setup.save(AccountExample.Owners, 'ownership.seeded', { ownerIds: [ActorId.Alice] });
    for (const query of ['memberId=bob', 'silo=foreign', 'assistantId=other', 'role=owner',
      'principal=other', 'grant=other', 'unknown=']) {
      const response = await setup.request({}, '/api/account?' + query);
      assert.equal(response.statusCode, 422);
      assert.deepEqual(accountReply(response), { status: AccountExample.Invalid });
    }
    const bob = await setup.request({ sub: 'bob-account', name: 'Bob at SSO' });
    assert.equal(bob.statusCode, 200);
    const bobReply = expect(accountReply(bob));
    bobReply.toMatchObject({ name: 'Bob at SSO', role: AccessRole.Member, assistant: 'not_requested' });
    const post = await setup.server.inject({ method: HttpMethod.Write, url: AccountExample.AccountPath });
    assert.equal(post.statusCode, 404);
  });

it('reports IAM and corrupt assistant records as unavailable', async function unavailableAccount()
{
  vi.stubEnv('LOG_LEVEL', 'error');
  const setup = fixture();
  join(setup, ActorId.Alice);
  setup.permission.mockRejectedValueOnce(new Error('private IAM details'));
  const unavailable = await setup.request();
  assert.equal(unavailable.statusCode, 503);
  assert.deepEqual(accountReply(unavailable), { status: AccountExample.Unavailable });
  assign(setup, ActorId.Alice, ActorId.Bob);
  const invalid = await setup.request();
  assert.equal(invalid.statusCode, 503);
  assert.deepEqual(accountReply(invalid), { status: AccountExample.Unavailable });
  const logs = setup.logs.join('');
  assert.ok(logs.includes('iam_unavailable'));
  assert.ok(logs.includes('assignment_unavailable'));
  assert.ok(!logs.includes('private IAM details'));
  assert.ok(!logs.includes('alice-sso@example.test'));
});

it('reports assignment before a computer exists and links to a ready persona review',
  async function truthfulProgress()
  {
    const setup = fixture();
    join(setup, ActorId.Alice, AccountExample.Provision);
    survey(setup, 3);
    const provisioning = await setup.request();
    assert.equal(provisioning.statusCode, 200);
    const provisioningReply = expect(accountReply(provisioning));
    provisioningReply.toMatchObject({ assistant: 'provisioning', next: 'survey' });
    assign(setup);
    const assigned = await setup.request();
    assert.equal(assigned.statusCode, 200);
    const assignedReply = expect(accountReply(assigned));
    assignedReply.toMatchObject({ assistant: AccountExample.Assigned, next: 'survey' });
    const { ciphertext, digest } = survey(setup, 4, 4);
    const completedSurveyReply = expect(accountReply(await setup.request()));
    completedSurveyReply.toMatchObject({ assistant: AccountExample.Assigned, next: 'persona' });
    const revisionId = setup.save('personal-alice', 'onboarding.persona_revised', {
      schemaVersion: 1, generation: 1, memberId: ActorId.Alice, revision: 1,
      rendererVersion: 'persona-v1', mode: AccountExample.Replace, encrypted: ciphertext,
      encryptedDigest: digest, keyRef: privateKeyId,
    });
    const candidate = await setup.request();
    assert.equal(candidate.statusCode, 200);
    const candidateReply = expect(accountReply(candidate));
    candidateReply.toMatchObject({ assistant: AccountExample.Assigned, next: 'persona' });
    assert.ok(!candidate.body.includes(revisionId));
    assert.ok(!candidate.body.includes(ciphertext));
    setup.save('personal-alice', 'onboarding.persona_approved', {
      schemaVersion: 1, memberId: ActorId.Alice, generation: 1, revision: 1, revisionId,
    });
    const approvedReply = expect(accountReply(await setup.request()));
    approvedReply.toMatchObject({ assistant: AccountExample.Assigned, next: 'persona' });
    const assistantId = personalAssistantId(AccountExample.Silo, ActorId.Alice);
    setup.save('personal-alice', AccountExample.WelcomeStarted, {
      schemaVersion: 1, memberId: ActorId.Alice, generation: 1, welcomeId: AccountExample.WelcomeId,
      scriptVersion: 'welcome-v1', variant: 'assistant', assignmentStatus: AccountExample.Assigned,
      revision: 1, revisionId, assistantId,
    });
    const latestReply = expect(accountReply(await setup.request()));
    latestReply.toMatchObject({ assistant: AccountExample.Assigned, next: 'persona' });

    /** Detect a premature read of a personal computer. */
    function readsComputer([subject]: Parameters<Fixture['readStream']>)
    {
      return subject.startsWith('computer-');
    }
    assert.equal(setup.readStream.mock.calls.some(readsComputer), false);
  });

it('lets the member choose to return to an incomplete survey after skipping it',
  async function skippedSurvey()
  {
    const setup = fixture();
    join(setup, ActorId.Alice, AccountExample.None);
    setup.save('personal-alice', 'onboarding.survey_skipped',
      { schemaVersion: 1, memberId: ActorId.Alice, generation: 1 });
    const response = await setup.request();
    assert.equal(response.statusCode, 200);
    const responseReply = expect(accountReply(response));
    responseReply.toMatchObject({ assistant: 'not_requested', next: 'survey' });
  });

it('refuses a feed binding for another saved sign-in identity', async function differentAdmission()
{
  const setup = fixture();
  join(setup, ActorId.Alice, AccountExample.Provision, 'somebody-else');
  const response = await setup.request();
  assert.equal(response.statusCode, 403);
  assert.deepEqual(accountReply(response), { status: AccountExample.Refused });
});

it('reports an unavailable group list when the bounded read cannot return all groups',
  async function tooManyGroups()
  {
    vi.stubEnv('LOG_LEVEL', 'error');
    const setup = fixture();
    join(setup, ActorId.Alice, AccountExample.None);
    const groupIds: string[] = [];
    for (let index = 0; index <= memberGroupLimit; index++) {
      groupIds.push('group-' + index);
    }
    setup.project(groupIds);
    const response = await setup.request();
    assert.equal(response.statusCode, 503);
    assert.deepEqual(accountReply(response), { status: AccountExample.Unavailable });
    const parametersCheck = expect(setup.query.mock.calls[0]?.[1]);
    parametersCheck.toContain(memberGroupLimit + 1);
    const logs = setup.logs.join('');
    assert.ok(logs.includes('member_group_limit'));
  });

/** Hold the group lookup while the test changes permission or session expiry. */
function pauseGroupRead(setup: Fixture)
{
  const ready = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<{ rows: { sequence: number; group_id: null }[] }>();

  /** Notify the test when the request reaches the group view. */
  function waitForGroups()
  {
    ready.resolve();
    return resume.promise;
  }
  setup.query.mockImplementationOnce(waitForGroups);

  /** Resume the pending lookup with the saved position. */
  function release()
  {
    resume.resolve({ rows: [{ sequence: 1, group_id: null }] });
  }
  return { ready: ready.promise, release };
}

it('refuses a member removed during a pending group read', async function removalDuringRead()
{
  const setup = fixture();
  join(setup, ActorId.Alice, AccountExample.None);
  const groupRead = pauseGroupRead(setup);
  const pending = setup.request();
  await groupRead.ready;
  setup.save(AccountExample.MemberStream, 'member.removed', { memberId: ActorId.Alice,
    removedBy: AccessRole.Owner });
  groupRead.release();
  const response = await pending;
  assert.equal(response.statusCode, 403);
  assert.deepEqual(accountReply(response), { status: AccountExample.Refused });
});

it('checks session expiry after a pending group read', async function expiryDuringRead()
{
  vi.useFakeTimers({ toFake: ['Date'] });
  const setup = fixture();
  join(setup, ActorId.Alice, AccountExample.None);
  const groupRead = pauseGroupRead(setup);
  const exp = Math.floor(Date.now() / 1000) + 60;
  const pending = setup.request({ exp });
  await groupRead.ready;
  vi.setSystemTime(exp * 1000);
  groupRead.release();
  const response = await pending;
  assert.equal(response.statusCode, 401);
  assert.deepEqual(accountReply(response), { status: AccountExample.Refused });
});

it('keeps the session refusal when the pending assignment read also fails',
  async function expiryDuringAssignment()
  {
    vi.useFakeTimers({ toFake: ['Date'] });
    const setup = fixture();
    join(setup, ActorId.Alice);
    assign(setup);
    const subject = 'assistant-' + personalAssistantId(AccountExample.Silo, ActorId.Alice);
    const ready = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();

    /** Simulate an unavailable assistant while the original session expires. */
    async function* failAfterWaiting(...args: Parameters<Fixture['readStream']>)
    {
      if (args[0] === subject) {
        ready.resolve();
        await resume.promise;
        throw new Error('private assignment details');
      }
      yield* setup.read(...args);
    }
    setup.readStream.mockImplementation(failAfterWaiting);
    const exp = Math.floor(Date.now() / 1000) + 60;
    const pending = setup.request({ exp });
    await ready.promise;
    vi.setSystemTime(exp * 1000);
    resume.resolve();
    const response = await pending;
    assert.equal(response.statusCode, 401);
    assert.deepEqual(accountReply(response), { status: AccountExample.Refused });
  });

it('refuses a changed identity binding and reports role changes after slow reads',
  async function bindingAndRoleDuringRead()
  {
    const setup = fixture();
    join(setup, ActorId.Alice);
    join(setup, ActorId.Bob);
    let changeIdentity = false;

    /** Alter the identity or role as the group view returns. */
    function changeDuringGroups()
    {
      if (changeIdentity)
        setup.members.set('alice-account', ActorId.Bob);
      else {
        setup.save(AccountExample.MemberStream, SharedEvent.MemberRoleChanged,
          { memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
            changedBy: AccessRole.Owner });
      }
      return Promise.resolve({ rows: [{ sequence: 2, group_id: null }] });
    }
    setup.query.mockImplementation(changeDuringGroups);
    const currentRole = await setup.request();
    assert.equal(currentRole.statusCode, 200);
    const currentRoleReply = expect(accountReply(currentRole));
    currentRoleReply.toMatchObject({ role: AccessRole.Admin });
    changeIdentity = true;
    const rebound = await setup.request();
    assert.equal(rebound.statusCode, 403);
    assert.deepEqual(accountReply(rebound), { status: AccountExample.Refused });
  });

it('keeps Account available while the group projection catches up',
  async function projectedGroupCatchUp()
  {
    const setup = fixture();
    join(setup, ActorId.Alice, AccountExample.None);
    setup.project([], 1);
    setup.save(AccountExample.OtherTeam, 'team.created', { teamId: 'other', name: 'Other',
      createdBy: AccessRole.Owner });
    setup.save(AccountExample.OtherTeam, 'team.member_added',
      { teamId: 'other', memberId: ActorId.Bob, addedBy: AccessRole.Owner });
    const behindOtherGroup = await setup.request();
    assert.equal(behindOtherGroup.statusCode, 200);
    const behindOtherGroupReply = expect(accountReply(behindOtherGroup));
    behindOtherGroupReply.toMatchObject({
      name: 'Alice at SSO', role: AccessRole.Member, assistant: 'not_requested', groups: null,
    });
    setup.project([]);
    const currentEmpty = await setup.request();
    assert.equal(currentEmpty.statusCode, 200);
    const currentEmptyReply = expect(accountReply(currentEmpty));
    currentEmptyReply.toMatchObject({ groups: [] });

    group(setup, 'new', 'New group', AccountExample.Directory);
    const behindOwnGroup = await setup.request();
    assert.equal(behindOwnGroup.statusCode, 200);
    const behindOwnGroupReply = expect(accountReply(behindOwnGroup));
    behindOwnGroupReply.toMatchObject({ groups: null });
    setup.project(['new']);
    const current = await setup.request();
    assert.equal(current.statusCode, 200);
    const currentReply = expect(accountReply(current));
    currentReply.toMatchObject({
      groups: [{ name: 'New group', membershipSource: AccountExample.Directory }],
    });

    setup.save('team-new', 'team.member_removed',
      { teamId: 'new', memberId: ActorId.Alice, removedBy: AccessRole.Owner });
    const behindRemoval = await setup.request();
    assert.equal(behindRemoval.statusCode, 200);
    const behindRemovalReply = expect(accountReply(behindRemoval));
    behindRemovalReply.toMatchObject({ groups: null });
    setup.project([]);
    const currentAfterRemoval = await setup.request();
    assert.equal(currentAfterRemoval.statusCode, 200);
    const currentAfterRemovalReply = expect(accountReply(currentAfterRemoval));
    currentAfterRemovalReply.toMatchObject({ groups: [] });

    /** Detect any use of global or unrelated team history. */
    function readsUnrelatedGroup([subject]: Parameters<Fixture['readStream']>)
    {
      return subject === AccountExample.EveryTeam || subject === AccountExample.OtherTeam;
    }
    const unexpectedReads = setup.readStream.mock.calls.filter(readsUnrelatedGroup);
    assert.deepEqual(unexpectedReads, []);
  });

it('links to neither survey nor persona when only chat is configured', async function chatOnly()
{
  const setup = fixture(AccountExample.Silo, config, false);
  join(setup, ActorId.Alice);
  const unfinished = await setup.request();
  assert.equal(unfinished.statusCode, 200);
  const unfinishedReply = expect(accountReply(unfinished));
  unfinishedReply.toMatchObject({ next: null });
  assign(setup);
  survey(setup, 4);
  const ready = await setup.request();
  assert.equal(ready.statusCode, 200);
  const readyReply = expect(accountReply(ready));
  readyReply.toMatchObject({ assistant: AccountExample.Assigned, next: null });

  /** Detect a survey read when only a chat service is available. */
  function readsSurvey([subject]: Parameters<Fixture['readStream']>)
  {
    return subject.startsWith('personal-');
  }
  assert.equal(setup.readStream.mock.calls.some(readsSurvey), false);
});

it('reopens Account without reading saved member and owner history from the beginning',
  async function retainsMembershipReads()
  {
    const setup = fixture();
    join(setup, ActorId.Alice, AccountExample.None);
    setup.save(AccountExample.Owners, 'ownership.seeded', { ownerIds: [ActorId.Alice] });
    assert.equal((await setup.request()).statusCode, 200);
    setup.readStream.mockClear();
    assert.equal((await setup.request()).statusCode, 200);

    /** Find repeated reads that replay a saved member or ownership stream. */
    function readsFromStart([subject, from = 1]: Parameters<Fixture['readStream']>)
    {
      return (subject === AccountExample.MemberStream || subject === AccountExample.Owners) && from === 1;
    }
    const unexpectedReads = setup.readStream.mock.calls.filter(readsFromStart);
    assert.deepEqual(unexpectedReads, []);
  });

it('labels a group database deadline without logging raw dependency details',
  async function groupReadDeadline()
  {
    vi.stubEnv('LOG_LEVEL', 'error');
    const setup = fixture();
    join(setup, ActorId.Alice, AccountExample.None);
    const error = new QueryDeadlineExceeded();
    error.message = 'private query details';
    setup.query.mockRejectedValueOnce(error);
    const response = await setup.request();
    assert.equal(response.statusCode, 503);
    assert.deepEqual(accountReply(response), { status: AccountExample.Unavailable });
    const logs = setup.logs.join('');
    assert.ok(logs.includes('database_timeout'));
    assert.ok(!logs.includes('private query details'));
  });
