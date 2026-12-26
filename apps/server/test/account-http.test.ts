import { OpenFgaClient } from '@openfga/sdk';
import { afterEach, expect, it, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession, type SessionData } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { serverEvent } from '@opencrane/event-store/server-event';
import { systemClock } from '@opencrane/event-store/clock';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { sha256Hex } from '@opencrane/events/digest';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { memberGroupLimit } from '@opencrane/protocol-people-members';
import { conversationKeys } from '@opencrane/projections/keys';
import { QueryDeadlineExceeded, type Query } from '@opencrane/projections/db';
import { buildServer } from '../src/server.ts';

const config = testAuthConfig({ expectedOrgId: 'org-test' });
const binding = {
  apiUrl: 'http://127.0.0.1:1', storeId: '01JS3Z6Q7ZASR9BZSXBMG1J4BE',
  authorizationModelId: '01JS3Z6R1NEKYHBJZEDH6MJQYN', silo: 'test',
};
type CheckResponse = Awaited<ReturnType<OpenFgaClient['check']>>;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- The check uses only the allowed field.
const allowed = { allowed: true } as CheckResponse;
const privateKeyId = 'key:' + 'a'.repeat(64);
const defaultSession: SessionData = {
  sub: 'alice-account', orgId: 'org-test', roles: ['owner'], name: 'Alice at SSO',
  email: 'alice-sso@example.test', emailVerified: true, idToken: 'private-id-token',
  authTime: 1, exp: 2_000_000_000,
};

let app: ReturnType<typeof buildServer> | undefined;
async function close() {
  await app?.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
}
afterEach(close);

function fixture(silo = 'test', auth = config, withOnboarding = true) {
  const rows = new Map<string, StoredEvent[]>();
  let sequence = 0;
  function save(subject: string, type: string, data: EventPayload) {
    sequence += 1;
    const id = type === 'onboarding.welcome_started' ? 'welcome-alice' : 'event-' + sequence;
    const event = serverEvent({
      id, commandId: 'command-' + sequence, subject, type, silo: 'test',
      data, principal: { kind: 'human', id: 'alice' },
    });
    if (type === 'assistant.created') {
      event.source = 'opencrane-lifecycle';
      event.principal = { kind: 'system', id: 'computer-lifecycle' };
    }
    rows.set(subject, [...(rows.get(subject) ?? []), { sequence, event }]);
    return event.id;
  }
  function savedRows(subject: string) {
    if (subject !== 'team-*') return rows.get(subject) ?? [];
    const events: StoredEvent[] = [];
    for (const [key, stream] of rows) {
      if (key.startsWith('team-')) events.push(...stream);
    }
    function byPosition(first: StoredEvent, second: StoredEvent) {
      return first.sequence - second.sequence;
    }
    return events.sort(byPosition);
  }
  async function* read(subject: string, from = 1, _deadline?: number, _includeCloses?: boolean,
    through = Infinity) {
    await Promise.resolve();
    for (const row of savedRows(subject)) {
      if (row.sequence >= from && row.sequence <= through) yield row;
    }
  }
  function position(subject: string) {
    return Promise.resolve(savedRows(subject).at(-1)?.sequence ?? 0);
  }
  function append() {
    throw new Error('Account attempted a write');
  }
  const readStream = vi.fn(read);
  const appendSpy = vi.fn(append);
  const storeOperations = { clock: systemClock, readStream, head: position, append: appendSpy };
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Stub the event store's read methods.
  const store = storeOperations as unknown as EventStore;
  function projectedRows(groups: string[], through = sequence) {
    function candidate(groupId: string) {
      return { sequence: through, group_id: groupId };
    }
    if (!groups.length) return [{ sequence: through, group_id: null }];
    return groups.map(candidate);
  }
  const query = vi.fn<Query['query']>();
  function emptyGroups() {
    return Promise.resolve({ rows: projectedRows([]) });
  }
  query.mockImplementation(emptyGroups);
  function project(groups: string[], through = sequence) {
    query.mockResolvedValue({ rows: projectedRows(groups, through) });
  }
  const members = new Map([['alice-account', 'alice'], ['bob-account', 'bob']]);
  function memberId(requestedSilo: string, issuer: string, subject: string) {
    expect(requestedSilo).toBe('test');
    expect(issuer).toBe(auth.issuerUrl);
    return Promise.resolve(members.get(subject));
  }
  const permission = vi.spyOn(OpenFgaClient.prototype, 'check').mockResolvedValue(allowed);
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- SQL results are explicit test fixtures.
  const db = { query } as unknown as Query;
  const chat = { silo, store, binding, db, feed: { memberId } };
  const keys = conversationKeys('/nonexistent/account-test-keys');
  const options = withOnboarding ? { chat, onboarding: { ...chat, keys } } : { chat };
  const logs: string[] = [];
  function write(message: string) {
    logs.push(message);
  }
  const server = buildServer(auth, { ...options, logDestination: { write } });
  app = server;
  async function request(changes: Partial<SessionData> = {}, url = '/api/account',
    issuer = auth) {
    const session = { ...defaultSession, ...changes };
    const cookie = encodeSession(issuer, session);
    const response = await server.inject({ url, cookies: { [auth.cookieName]: cookie } });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(appendSpy).not.toHaveBeenCalled();
    return response;
  }
  return { save, request, permission, query, readStream, read, server, project, members, logs };
}
type Fixture = ReturnType<typeof fixture>;

function join(setup: Fixture, memberId: string, personalAssistant?: 'none' | 'provision',
  subject = memberId + '-account') {
  return setup.save('member-' + memberId, 'member.joined', {
    memberId, role: 'member', email: memberId + '-invited@example.test',
    displayName: memberId + '-invited', ...(personalAssistant ? { personalAssistant } : {}),
    identity: { issuer: config.issuerUrl, sub: subject },
  });
}

function group(setup: Fixture, teamId: string, name: string,
  membershipSource?: 'local' | 'identity_provider') {
  const subject = 'team-' + teamId;
  setup.save(subject, 'team.created', { teamId, name, createdBy: 'owner' });
  setup.save(subject, 'team.member_added', {
    teamId, memberId: 'alice', addedBy: 'owner', ...(membershipSource ? { membershipSource } : {}),
  });
}

function assign(setup: Fixture, memberId = 'alice', ownerId = memberId) {
  const assistantId = personalAssistantId('test', memberId);
  setup.save('assistant-' + assistantId, 'assistant.created',
    { assistantId, kind: 'personal', ownerId });
}

function survey(setup: Fixture, steps: number, first = 1) {
  const encrypted = Buffer.from('private-survey-and-persona');
  const ciphertext = encrypted.toString('base64');
  const digest = sha256Hex(encrypted);
  for (let step = first; step <= steps; step += 1) {
    setup.save('personal-alice', 'onboarding.survey_step_saved', {
      schemaVersion: 1, generation: 1, memberId: 'alice', step, ciphertext,
      ciphertextDigest: digest, keyId: privateKeyId,
    });
  }
  return { ciphertext, digest };
}

it('returns verified own identity, saved role and only own current group facts', async function ownAccount() {
  const setup = fixture();
  join(setup, 'alice', 'none');
  join(setup, 'bob');
  setup.save('member-alice', 'member.role_changed',
    { memberId: 'alice', previousRole: 'member', newRole: 'admin', changedBy: 'owner' });
  group(setup, 'local', 'Colleagues');
  group(setup, 'synced', 'Directory group', 'identity_provider');
  group(setup, 'removed', 'Former group');
  setup.save('team-removed', 'team.member_removed',
    { teamId: 'removed', memberId: 'alice', removedBy: 'owner' });
  setup.project(['local', 'synced', 'removed']);
  const response = await setup.request();
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({
    name: 'Alice at SSO', email: 'alice-sso@example.test', provider: 'Single sign-on',
    role: 'admin', groups: [
      { name: 'Colleagues', membershipSource: 'local' },
      { name: 'Directory group', membershipSource: 'identity_provider' },
    ],
    assistant: 'not_requested', next: 'survey',
  });
  expect(setup.query.mock.calls[0]?.[1]?.slice(0, 2)).toEqual(['test', 'alice']);
  expect(setup.permission).toHaveBeenCalledTimes(1);
  expect(response.body).not.toContain('private-id-token');
  expect(response.body).not.toContain('alice-invited');
});

it('reports current ownership and never fills missing or unverified identity from admission',
  async function noIdentityGuess() {
    const auth = { ...config, providerLabel: 'Work sign-in' };
    const setup = fixture('test', auth);
    join(setup, 'alice');
    setup.save('ownership-test', 'ownership.seeded', { ownerIds: ['alice'] });
    const withoutClaims = await setup.request({ name: undefined, email: undefined });
    expect(withoutClaims.statusCode).toBe(200);
    expect(withoutClaims.json()).toMatchObject({
      name: null, email: null, provider: 'Work sign-in', role: 'owner', assistant: 'provisioning',
    });
    const unverified = await setup.request({ emailVerified: false });
    expect(unverified.statusCode).toBe(200);
    expect(unverified.json()).toMatchObject({ email: null, name: 'Alice at SSO' });
  });

it('refuses expired, wrong issuer, wrong organisation, missing and removed membership',
  async function refusedSessions() {
    const setup = fixture();
    join(setup, 'alice');
    const expired = await setup.request({ exp: 1 });
    expect(expired.statusCode).toBe(401);
    const wrongIssuer = testAuthConfig({ ...config, issuerUrl: 'https://other.example.test' });
    expect((await setup.request({}, '/api/account', wrongIssuer)).statusCode).toBe(401);
    expect((await setup.request({ orgId: 'another-org' })).statusCode).toBe(403);
    expect((await setup.request({ sub: 'not-admitted' })).statusCode).toBe(403);
    expect(setup.query).not.toHaveBeenCalled();
    setup.save('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'owner' });
    const removed = await setup.request();
    expect(removed.statusCode).toBe(403);
    expect(removed.json()).toEqual({ status: 'refused' });
  });

it('refuses access when the deployment silo does not match the permissions binding',
  async function wrongSilo() {
    const setup = fixture('foreign');
    join(setup, 'alice');
    const response = await setup.request();
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
    expect(setup.permission).not.toHaveBeenCalled();
  });

it('does not accept another person or authority in the query, including for owners',
  async function foreignAccount() {
    const setup = fixture();
    join(setup, 'alice');
    join(setup, 'bob', 'none');
    setup.save('ownership-test', 'ownership.seeded', { ownerIds: ['alice'] });
    for (const query of ['memberId=bob', 'silo=foreign', 'assistantId=other', 'role=owner',
      'principal=other', 'grant=other', 'unknown=']) {
      const response = await setup.request({}, '/api/account?' + query);
      expect(response.statusCode).toBe(422);
      expect(response.json()).toEqual({ status: 'invalid' });
    }
    const bob = await setup.request({ sub: 'bob-account', name: 'Bob at SSO' });
    expect(bob.statusCode).toBe(200);
    expect(bob.json()).toMatchObject({ name: 'Bob at SSO', role: 'member', assistant: 'not_requested' });
    const post = await setup.server.inject({ method: 'POST', url: '/api/account' });
    expect(post.statusCode).toBe(404);
  });

it('reports IAM and corrupt assistant records as unavailable', async function unavailableAccount() {
  vi.stubEnv('LOG_LEVEL', 'error');
  const setup = fixture();
  join(setup, 'alice');
  setup.permission.mockRejectedValueOnce(new Error('private IAM details'));
  const unavailable = await setup.request();
  expect(unavailable.statusCode).toBe(503);
  expect(unavailable.json()).toEqual({ status: 'unavailable' });
  assign(setup, 'alice', 'bob');
  const invalid = await setup.request();
  expect(invalid.statusCode).toBe(503);
  expect(invalid.json()).toEqual({ status: 'unavailable' });
  const logs = setup.logs.join('');
  expect(logs).toContain('iam_unavailable');
  expect(logs).toContain('assignment_unavailable');
  expect(logs).not.toContain('private IAM details');
  expect(logs).not.toContain('alice-sso@example.test');
});

it('reports assignment before a computer exists and links to a ready persona review',
  async function truthfulProgress() {
    const setup = fixture();
    join(setup, 'alice', 'provision');
    survey(setup, 3);
    const provisioning = await setup.request();
    expect(provisioning.statusCode).toBe(200);
    expect(provisioning.json()).toMatchObject({ assistant: 'provisioning', next: 'survey' });
    assign(setup);
    const assigned = await setup.request();
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json()).toMatchObject({ assistant: 'assigned', next: 'survey' });
    const { ciphertext, digest } = survey(setup, 4, 4);
    expect((await setup.request()).json()).toMatchObject({ assistant: 'assigned', next: 'persona' });
    const revisionId = setup.save('personal-alice', 'onboarding.persona_revised', {
      schemaVersion: 1, generation: 1, memberId: 'alice', revision: 1,
      rendererVersion: 'persona-v1', mode: 'replace', encrypted: ciphertext,
      encryptedDigest: digest, keyRef: privateKeyId,
    });
    const candidate = await setup.request();
    expect(candidate.statusCode).toBe(200);
    expect(candidate.json()).toMatchObject({ assistant: 'assigned', next: 'persona' });
    expect(candidate.body).not.toContain(revisionId);
    expect(candidate.body).not.toContain(ciphertext);
    setup.save('personal-alice', 'onboarding.persona_approved', {
      schemaVersion: 1, memberId: 'alice', generation: 1, revision: 1, revisionId,
    });
    expect((await setup.request()).json()).toMatchObject({ assistant: 'assigned', next: 'persona' });
    const assistantId = personalAssistantId('test', 'alice');
    setup.save('personal-alice', 'onboarding.welcome_started', {
      schemaVersion: 1, memberId: 'alice', generation: 1, welcomeId: 'welcome-alice',
      scriptVersion: 'welcome-v1', variant: 'assistant', assignmentStatus: 'assigned',
      revision: 1, revisionId, assistantId,
    });
    expect((await setup.request()).json()).toMatchObject({ assistant: 'assigned', next: 'persona' });
    function readsComputer([subject]: Parameters<Fixture['readStream']>) {
      return subject.startsWith('computer-');
    }
    expect(setup.readStream.mock.calls.some(readsComputer)).toBe(false);
  });

it('lets the member choose to return to an incomplete survey after skipping it',
  async function skippedSurvey() {
    const setup = fixture();
    join(setup, 'alice', 'none');
    setup.save('personal-alice', 'onboarding.survey_skipped',
      { schemaVersion: 1, memberId: 'alice', generation: 1 });
    const response = await setup.request();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ assistant: 'not_requested', next: 'survey' });
  });

it('refuses a feed binding for another saved sign-in identity', async function differentAdmission() {
  const setup = fixture();
  join(setup, 'alice', 'provision', 'somebody-else');
  const response = await setup.request();
  expect(response.statusCode).toBe(403);
  expect(response.json()).toEqual({ status: 'refused' });
});

it('reports an unavailable group list when the bounded read cannot return all groups',
  async function tooManyGroups() {
    vi.stubEnv('LOG_LEVEL', 'error');
    const setup = fixture();
    join(setup, 'alice', 'none');
    function candidate(_value: unknown, index: number) {
      return 'group-' + index;
    }
    setup.project(Array.from({ length: memberGroupLimit + 1 }, candidate));
    const response = await setup.request();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
    const parameters = setup.query.mock.calls[0]?.[1];
    expect(parameters).toContain(memberGroupLimit + 1);
    expect(setup.logs.join('')).toContain('member_group_limit');
  });

function pauseGroupRead(setup: Fixture) {
  const ready = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<{ rows: { sequence: number; group_id: null }[] }>();
  function waitForGroups() {
    ready.resolve();
    return resume.promise;
  }
  setup.query.mockImplementationOnce(waitForGroups);
  function release() {
    resume.resolve({ rows: [{ sequence: 1, group_id: null }] });
  }
  return { ready: ready.promise, release };
}

it('refuses a member removed during a pending group read', async function removalDuringRead() {
  const setup = fixture();
  join(setup, 'alice', 'none');
  const groupRead = pauseGroupRead(setup);
  const pending = setup.request();
  await groupRead.ready;
  setup.save('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'owner' });
  groupRead.release();
  const response = await pending;
  expect(response.statusCode).toBe(403);
  expect(response.json()).toEqual({ status: 'refused' });
});

it('checks session expiry after a pending group read', async function expiryDuringRead() {
  vi.useFakeTimers({ toFake: ['Date'] });
  const setup = fixture();
  join(setup, 'alice', 'none');
  const groupRead = pauseGroupRead(setup);
  const exp = Math.floor(Date.now() / 1000) + 60;
  const pending = setup.request({ exp });
  await groupRead.ready;
  vi.setSystemTime(exp * 1000);
  groupRead.release();
  const response = await pending;
  expect(response.statusCode).toBe(401);
  expect(response.json()).toEqual({ status: 'refused' });
});

it('keeps the session refusal when the pending assignment read also fails',
  async function expiryDuringAssignment() {
    vi.useFakeTimers({ toFake: ['Date'] });
    const setup = fixture();
    join(setup, 'alice');
    assign(setup);
    const subject = 'assistant-' + personalAssistantId('test', 'alice');
    const ready = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    async function* failAfterWaiting(...args: Parameters<Fixture['readStream']>) {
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
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ status: 'refused' });
  });

it('refuses a changed identity binding and reports role changes after slow reads',
  async function bindingAndRoleDuringRead() {
    const setup = fixture();
    join(setup, 'alice');
    join(setup, 'bob');
    let changeIdentity = false;
    function changeDuringGroups() {
      if (changeIdentity) setup.members.set('alice-account', 'bob');
      else {
        setup.save('member-alice', 'member.role_changed',
          { memberId: 'alice', previousRole: 'member', newRole: 'admin', changedBy: 'owner' });
      }
      return Promise.resolve({ rows: [{ sequence: 2, group_id: null }] });
    }
    setup.query.mockImplementation(changeDuringGroups);
    const currentRole = await setup.request();
    expect(currentRole.statusCode).toBe(200);
    expect(currentRole.json()).toMatchObject({ role: 'admin' });
    changeIdentity = true;
    const rebound = await setup.request();
    expect(rebound.statusCode).toBe(403);
    expect(rebound.json()).toEqual({ status: 'refused' });
  });

it('keeps Account available while the group projection catches up',
  async function projectedGroupCatchUp() {
    const setup = fixture();
    join(setup, 'alice', 'none');
    setup.project([], 1);
    setup.save('team-other', 'team.created', { teamId: 'other', name: 'Other', createdBy: 'owner' });
    setup.save('team-other', 'team.member_added',
      { teamId: 'other', memberId: 'bob', addedBy: 'owner' });
    const behindOtherGroup = await setup.request();
    expect(behindOtherGroup.statusCode).toBe(200);
    expect(behindOtherGroup.json()).toMatchObject({
      name: 'Alice at SSO', role: 'member', assistant: 'not_requested', groups: null,
    });
    setup.project([]);
    const currentEmpty = await setup.request();
    expect(currentEmpty.statusCode).toBe(200);
    expect(currentEmpty.json()).toMatchObject({ groups: [] });

    group(setup, 'new', 'New group', 'identity_provider');
    const behindOwnGroup = await setup.request();
    expect(behindOwnGroup.statusCode).toBe(200);
    expect(behindOwnGroup.json()).toMatchObject({ groups: null });
    setup.project(['new']);
    const current = await setup.request();
    expect(current.statusCode).toBe(200);
    expect(current.json()).toMatchObject({
      groups: [{ name: 'New group', membershipSource: 'identity_provider' }],
    });

    setup.save('team-new', 'team.member_removed',
      { teamId: 'new', memberId: 'alice', removedBy: 'owner' });
    const behindRemoval = await setup.request();
    expect(behindRemoval.statusCode).toBe(200);
    expect(behindRemoval.json()).toMatchObject({ groups: null });
    setup.project([]);
    const currentAfterRemoval = await setup.request();
    expect(currentAfterRemoval.statusCode).toBe(200);
    expect(currentAfterRemoval.json()).toMatchObject({ groups: [] });

    function readsUnrelatedGroup([subject]: Parameters<Fixture['readStream']>) {
      return subject === 'team-*' || subject === 'team-other';
    }
    expect(setup.readStream.mock.calls.filter(readsUnrelatedGroup)).toEqual([]);
  });

it('links to neither survey nor persona when only chat is configured', async function chatOnly() {
  const setup = fixture('test', config, false);
  join(setup, 'alice');
  const unfinished = await setup.request();
  expect(unfinished.statusCode).toBe(200);
  expect(unfinished.json()).toMatchObject({ next: null });
  assign(setup);
  survey(setup, 4);
  const ready = await setup.request();
  expect(ready.statusCode).toBe(200);
  expect(ready.json()).toMatchObject({ assistant: 'assigned', next: null });
  function readsSurvey([subject]: Parameters<Fixture['readStream']>) {
    return subject.startsWith('personal-');
  }
  expect(setup.readStream.mock.calls.some(readsSurvey)).toBe(false);
});

it('reopens Account without reading saved member and owner history from the beginning',
  async function retainsMembershipReads() {
    const setup = fixture();
    join(setup, 'alice', 'none');
    setup.save('ownership-test', 'ownership.seeded', { ownerIds: ['alice'] });
    expect((await setup.request()).statusCode).toBe(200);
    setup.readStream.mockClear();
    expect((await setup.request()).statusCode).toBe(200);
    function readsFromStart([subject, from = 1]: Parameters<Fixture['readStream']>) {
      return (subject === 'member-alice' || subject === 'ownership-test') && from === 1;
    }
    expect(setup.readStream.mock.calls.filter(readsFromStart)).toEqual([]);
  });

it('labels a group database deadline without logging raw dependency details',
  async function groupReadDeadline() {
    vi.stubEnv('LOG_LEVEL', 'error');
    const setup = fixture();
    join(setup, 'alice', 'none');
    const error = new QueryDeadlineExceeded();
    error.message = 'private query details';
    setup.query.mockRejectedValueOnce(error);
    const response = await setup.request();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
    expect(setup.logs.join('')).toContain('database_timeout');
    expect(setup.logs.join('')).not.toContain('private query details');
  });
