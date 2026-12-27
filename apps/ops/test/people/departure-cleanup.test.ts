/** @file Check departure cleanup, retries and isolation after a member returns. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { openfga } from '@opencrane/authz-fixture';
import { field, history, lifecycleHandlers } from '@opencrane/computers-lifecycle';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { appendEvent, event, natsFixture } from '@opencrane/nats-broker-fixture';
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantGrantResource, AssistantKind } from '@opencrane/events-agents/kinds';
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';
import {
  computerClaimed, computerLost, computerReady, computerResumed, computerRetired, computerSuspended,
} from '@opencrane/events-computers/lifecycle';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { grantGivenDataSchema } from '@opencrane/events-grants';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import type { GrantRecipientKind } from '@opencrane/events-grants/types';
import { MemberRole, teamCreated } from '@opencrane/events-people-membership';
import { departureCleanupCompletedSchema, MemberEvent } from '@opencrane/events-people-membership/records';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { modelGrantHandler } from '@opencrane/models-access/grants';
import { createLogger } from '@opencrane/observability';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { members } from '@opencrane/projections-people-members';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { readEvents } from '@opencrane/projections/event-range';
import { database } from '@opencrane/projections-database/testing';

const departingMember = 'alice';
const removedMemberStream = 'member-alice';
const personalAssistant = 'personal';
const firstModel = 'test-model';
const excessGroups = 100;
const workerSource = 'opencrane-worker';
const teamMemberAdded = 'team.member_added';
const teamMemberRemoved = 'team.member_removed';
const connectionCreated = 'connection.created';
const memoryRead = 'memory_read';
const completedTurn = 'completed';

/** Choose which saved input, permission check or storage operation fails. */
const Failure = {
  Behind: 'behind',
  Missing: 'missing',
  Limits: 'limits',
  Append: 'append',
  Read: 'read',
  Membership: 'membership',
} as const;

/** Distinguish the changes another request can finish before cleanup starts. */
const PriorRemoval = {
  Group: 'group',
  Grant: 'grant',
} as const;

/** Translate welcome grant recipients into the identities checked by OpenFGA. */
function permissionIdentity(recipient: GrantRecipientKind)
{
  const person = 'person' as const;
  if (recipient === GranteeKind.Member)
    return person;
  return GranteeKind.Assistant;
}

let nats: Awaited<ReturnType<typeof natsFixture>>;
let storage: Awaited<ReturnType<typeof database>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let auth: ReturnType<typeof memberAuthorisation>;
let runner: ProjectionRunner;
let removal: EventEnvelope;
let counter = 0;

async function group(teamId: string)
{
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: `team-${teamId}`, type: teamCreated,
    data: { teamId, name: teamId, createdBy: 'owner' },
  });
  for (const memberId of ['alice', 'bob']) {
    await appendEvent(nats.store, {
      id: `departure-${++counter}`, silo: 'test',
      subject: `team-${teamId}`, type: teamMemberAdded,
      data: { teamId, memberId, addedBy: 'owner' },
    });
  }
}

async function grant(granteeKind: GrantRecipientKind, granteeId: string, resourceId: string = firstModel)
{
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: grantStream(AssistantGrantResource.Model, resourceId), type: GrantEventType.Given,
    data: {
      resourceType: AssistantGrantResource.Model, resourceId, granteeKind, granteeId, grantedBy: 'owner',
    },
  });
}

async function setup()
{
  nats = await natsFixture();
  storage = await database('pg');
  fga = await openfga();
  const binding = await createStore(fga.apiUrl, 'test');
  auth = memberAuthorisation(binding, nats.store);
  runner = new ProjectionRunner(storage.db, nats.reader, createLogger('departure-test'));
  await runner.initialise(members);
  for (const memberId of ['alice', 'bob']) {
    await appendEvent(nats.store, {
      id: `departure-${++counter}`, silo: 'test',
      subject: `member-${memberId}`, type: MemberEvent.Joined,
      data: {
        memberId, role: MemberRole.Member, email: `${memberId}@example.test`, displayName: memberId,
      },
    });
  }
  await group('early');
  for (const [assistantId, ownerId, kind] of [
    ['personal', 'alice', 'personal'], ['shared', 'early', 'team'], ['other', 'bob', 'personal'],
  ]) {
    await appendEvent(nats.store, {
      id: `departure-${++counter}`, silo: 'test',
      subject: `assistant-${assistantId}`, type: AssistantEventType.Created,
      data: { assistantId, ownerId, kind },
    });
    await grant(GranteeKind.Assistant, assistantId!);
  }
  for (const assistantId of ['personal', 'shared', 'other']) {
    await appendEvent(nats.store, {
      id: `departure-${++counter}`, silo: 'test',
      subject: `computer-${assistantId}`, type: computerClaimed,
      data: {
        assistantId, computerId: `desk-${assistantId}`, generation: 1, tokenId: 'token:fixture',
      },
    });
  }
  await computerEvent('personal', computerReady);
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'connection-existing', type: connectionCreated,
    data: {
      userId: 'alice', serverId: 'mcp', profile: 'default', secretRef: 'secret:fixture',
    },
  });
  await grant(GranteeKind.Member, 'alice');
  await grant(GranteeKind.Member, 'bob');
  await grant(GranteeKind.Team, 'early');
  removal = (await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'member-alice', type: MemberEvent.Removed,
    data: {
      memberId: 'alice', removedBy: 'owner', reviewRevision: 'a'.repeat(64),
    },
  })).event;
  await runner.run(members);
}
beforeEach(setup);

async function close()
{
  vi.restoreAllMocks();
  await fga?.close();
  await storage?.close();
  await nats?.close();
}
afterEach(close);

async function deliver()
{
  expect(dispatcherHandlerNames({})).toContain('cleanup-departure');
  const module = await import('../../src/departure-cleanup.ts');
  function clock()
  {
    return Date.parse('2026-10-13T12:00:00Z');
  }
  const handler = module.departureCleanupHandler(nats.store, auth, clock);
  await handler.handle(removal, storage.db);
}

async function applyPermissions()
{
  for await (const row of readEvents(nats.store, 1, await nats.store.head())) {
    if (auth.handler.eventTypes.includes(row.event.type)) {
      await auth.handler.handle(row.event, storage.db);
    }
  }
}

async function currentResources()
{
  await group('late');
  await grant(GranteeKind.Team, 'late');
  await grant(GranteeKind.Member, 'alice', 'later-model');
  await runner.run(members);
  await expect(deliver()).rejects.toThrow('Departure permissions pending');
  const removals: EventEnvelope['data'][] = [];
  const revocations: EventEnvelope['data'][] = [];
  for await (const row of readEvents(nats.store, 1, await nats.store.head())) {
    if (row.event.type === teamMemberRemoved)
      removals.push(row.event.data);
    if (row.event.type === GrantEventType.Revoked)
      revocations.push(row.event.data);
  }
  expect(removals).toEqual([
    { teamId: 'early', memberId: 'alice', removedBy: 'opencrane-worker' },
    { teamId: 'late', memberId: 'alice', removedBy: 'opencrane-worker' },
  ]);
  expect(revocations).toHaveLength(3);
  expect(revocations).toEqual(expect.arrayContaining([
    expect.objectContaining({ granteeKind: GranteeKind.Member, granteeId: 'alice' }),
    expect.objectContaining({ granteeKind: GranteeKind.Assistant, granteeId: 'personal' }),
  ]));
  const personal = await history(nats.store, 'assistant-personal');
  expect(personal.at(-1)?.event.data).toEqual({ assistantId: 'personal',
    active: false, changedFields: ['active'], changedBy: 'opencrane-worker' });
  expect(await history(nats.store, 'assistant-shared')).toHaveLength(1);
  expect(await history(nats.store, 'assistant-other')).toHaveLength(1);
  expect(await history(nats.store, 'computer-*')).toHaveLength(5);
  expect(await history(nats.store, 'connection-*')).toHaveLength(1);
  expect(await history(nats.store, 'memberaudit-*')).toEqual([]);
  await finish();
  expect(await auth.team('alice', 'late')).toMatchObject({ allowed: false });
  expect(await auth.team('bob', 'late')).toMatchObject({ allowed: true });
  expect(await auth.use('assistant', 'personal', 'model', 'test-model'))
    .toMatchObject({ allowed: false });
  expect(await auth.use('assistant', 'shared', 'model', 'test-model'))
    .toMatchObject({ allowed: true });
}
it('cleans current groups and personal grants, leaving shared and other member access intact',
  currentResources);

async function welcomeGrants()
{
  const memberId = 'welcome';
  const assistantId = personalAssistantId('test', memberId);
  const joined = {
    id: `departure-${++counter}`, silo: 'test', subject: `member-${memberId}`,
    type: MemberEvent.Joined,
    data: { memberId, role: MemberRole.Member, email: 'welcome@example.test', displayName: 'Welcome' },
  };
  await appendEvent(nats.store, joined);
  const assistant = {
    id: `departure-${++counter}`, silo: 'test', subject: `assistant-${assistantId}`,
    type: AssistantEventType.Created, data: { assistantId, ownerId: memberId, kind: AssistantKind.Personal },
  };
  await appendEvent(nats.store, assistant);
  const example = event(`departure-${++counter}`, `personal-${memberId}`, 'onboarding.completed');
  const completed = { ...example, silo: 'test', source: 'opencrane-ops',
    principal: { kind: PrincipalKind.System, id: 'onboarding-completion' },
    data: { ...example.data, memberId, variant: 'assistant' } };
  const command = { event: completed, expectedSequence: 0 };
  expect((await nats.store.append(command)).status).toBe('appended');
  const handler = modelGrantHandler(nats.store);
  await handler.handle(completed, storage.db);
  await applyPermissions();
  const resources = [
    { resourceType: AssistantGrantResource.ToolServer, resourceId: 'memory' },
    { resourceType: memoryRead, resourceId: memoryScopeId('test', 'person', memberId) },
  ];
  const grants: ReturnType<typeof grantGivenDataSchema.parse>[] = [];
  for (const resource of resources) {
    const rows = await history(nats.store, grantStream(resource.resourceType, resource.resourceId));
    for (const { event: saved } of rows) {
      const grant = grantGivenDataSchema.parse(saved.data);
      const identityKind = permissionIdentity(grant.granteeKind);
      const permission = await auth.use(identityKind, grant.granteeId,
        grant.resourceType, grant.resourceId);
      expect(permission.allowed).toBe(true);
      grants.push(grant);
    }
  }
  expect(grants).toHaveLength(4);
  const removed = {
    id: `departure-${++counter}`, silo: 'test', subject: `member-${memberId}`,
    type: MemberEvent.Removed,
    data: { memberId, removedBy: 'owner', reviewRevision: 'a'.repeat(64) },
  };
  const saved = await appendEvent(nats.store, removed);
  removal = saved.event;
  await runner.run(members);
  return grants;
}

async function revokesWelcomeGrants()
{
  const grants = await welcomeGrants();
  await expect(deliver()).rejects.toThrow('Departure permissions pending');
  await finish();
  const revocationIds: string[] = [];
  for (const grant of grants) {
    const subject = grantStream(grant.resourceType, grant.resourceId);
    const rows = await history(nats.store, subject);
    function revokesGrant(row: typeof rows[number])
    {
      return row.event.type === GrantEventType.Revoked &&
        field(row.event.data, 'granteeKind') === grant.granteeKind &&
        field(row.event.data, 'granteeId') === grant.granteeId;
    }
    const revocation = rows.find(revokesGrant);
    expect(revocation, `Saved revocation for ${grant.granteeKind} ${grant.resourceType}`)
      .toBeDefined();
    revocationIds.push(revocation!.event.id);
    expect(await auth.applied(revocation!.event.id)).toBe(true);
    const identityKind = permissionIdentity(grant.granteeKind);
    const permission = await auth.use(identityKind, grant.granteeId,
      grant.resourceType, grant.resourceId);
    expect(permission.allowed, `Revoked ${grant.granteeKind} ${grant.resourceType}`).toBe(false);
  }
  const saved = await completion('welcome');
  const completed = departureCleanupCompletedSchema.parse(saved.data);
  expect(completed.sections.grants).toEqual(expect.arrayContaining(revocationIds));
}
it('revokes every welcome-created member and personal assistant grant after removal',
  revokesWelcomeGrants);

async function retries()
{
  const appendCommand = nats.store.append.bind(nats.store);
  async function loseReply(command: Parameters<typeof appendCommand>[0]): Promise<never>
  {
    await appendCommand(command);
    throw new Error('Reply lost');
  }
  const failing = vi.spyOn(nats.store, 'append');
  failing.mockImplementationOnce(loseReply);
  await expect(deliver()).rejects.toThrow('Reply lost');
  failing.mockRestore();
  await runner.run(members);
  await Promise.allSettled([deliver(), deliver()]);
  await runner.run(members);
  await finish();
  const saved = await nats.store.head();
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'assistant-personal', type: AssistantEventType.SettingsChanged,
    data: {
      assistantId: 'personal', changedBy: 'owner', changedFields: ['persona'],
    },
  });
  await runner.run(members);
  await deliver();
  expect(await nats.store.head()).toBe(saved + 1);
  const outcomes: EventEnvelope[] = [];
  for await (const row of readEvents(nats.store, 1, saved)) {
    if (row.event.source !== workerSource)
      continue;
    expect(row.event.id).toMatch(/^[a-f0-9]{64}$/u);
    expect(row.event.commandId).toBe(row.event.id);
    expect(row.event.time).toBe('2026-10-13T12:00:00.000Z');
    outcomes.push(row.event);
  }
  expect(outcomes).toHaveLength(5);
  expect(new Set(outcomes.map(eventId)).size).toBe(5);
}
it('keeps one outcome across concurrent delivery, a lost reply and later unrelated settings',
  retries);
function eventId(record: EventEnvelope)
{
  return record.id;
}

async function unavailable(mode: string)
{
  if (mode === Failure.Behind)
    await group('unprojected');
  if (mode === Failure.Missing)
    await storage.db.query('DELETE FROM inventory_inputs_backfill');
  if (mode === Failure.Limits) {
    for (let index = 0; index < excessGroups; index++)
    {
      await group(`extra-${index}`);
    }
    await runner.run(members);
  }
  if (mode === Failure.Append) {
    const failure = { status: AppendStatus.Unavailable, cause: new Error('Append unavailable') };
    const writeEvent = vi.spyOn(nats.store, 'append');
    writeEvent.mockResolvedValue(failure);
  }
  if (mode === Failure.Read) {
    const readPosition = vi.spyOn(nats.store, 'head');
    readPosition.mockRejectedValue(new Error('Read unavailable'));
  }
  const before = await nats.reader.head();
  await expect(deliver()).rejects.toThrow();
  expect(await nats.reader.head()).toBe(before);
}
const unavailableCases = [
  Failure.Behind, Failure.Missing, Failure.Limits, Failure.Append, Failure.Read,
];
it.each(unavailableCases)(
  'saves no result when inventory or storage is unavailable: %s', unavailable);

async function oldRemoval()
{
  const before = await nats.store.head();
  removal = { ...removal, data: { memberId: 'alice', removedBy: 'owner' } };
  await deliver();
  expect(await nats.store.head()).toBe(before);
  removal = (await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'member-alice', type: MemberEvent.Removed,
    data: removal.data,
  })).event;
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'member-alice', type: MemberEvent.RoleChanged,
    data: {
      memberId: 'alice', previousRole: MemberRole.Member, newRole: MemberRole.Admin, changedBy: 'owner',
    },
  });
  await deliver();
  expect(await nats.store.head()).toBe(before + 2);
  removal = { ...removal, id: 'not-saved', data: {
    memberId: 'alice', removedBy: 'owner', reviewRevision: 'b'.repeat(64),
  } };
  await expect(deliver()).rejects.toThrow('Departure removal was not saved');
  expect(await nats.store.head()).toBe(before + 2);
}
it('ignores an old unreviewed removal after later events and refuses an unsaved departure',
  oldRemoval);

async function replayAndUpgrade()
{
  const before = await nats.store.head();
  await runner.rebuild(members);
  expect(await nats.store.head()).toBe(before);
  const options = { db: storage.db, logger: createLogger('upgrade-test'),
    silo: 'test', handlers: [] };
  const runtime = new HandlerRuntime(options);
  await runtime.start();
  await runtime.stop();
  await storage.db.query(`CREATE TABLE handler_dispatcher (
    id INTEGER PRIMARY KEY, silo TEXT, manifest TEXT, sequence BIGINT)`);
  await storage.db.query("INSERT INTO handler_dispatcher VALUES (1, 'test', '[]', $1)", [before]);
  const current = await storage.db.query<{ name: string }>('SELECT current_database() AS name');
  const url = new URL(process.env['PG_TEST_URL']!);
  url.pathname = `/${current.rows[0]!.name}`;
  const env = { ...process.env, ...nats.env('projection'), DATABASE_URL: url.href, SILO_ID: 'test' };
  const execute = promisify(execFile);
  const preview = await execute('npm', ['run', 'ops', '--', 'upgrade-handlers', '--dry-run'], { env });
  expect(preview.stdout).toContain('cleanup-departure');
  expect(preview.stdout).toContain('member.removed');
  expect(await nats.store.head()).toBe(before);
}
it('rebuilds without effects and previews the added subscription without running cleanup',
  replayAndUpgrade);

async function computerEvent(assistantId: string, type: string)
{
  const data: { assistantId: string; computerId: string; tokenId?: string } = {
    assistantId, computerId: `desk-${assistantId}`,
  };
  if (type === computerResumed)
    data['tokenId'] = 'token:fixture';
  return (await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: `computer-${assistantId}`, type, data,
  })).event;
}

async function finish()
{
  await runner.run(members);
  await applyPermissions();
  await deliver();
}

async function completion(memberId: string = departingMember)
{
  const rows = await history(nats.store, `memberaudit-${memberId}`);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.event.type).toBe('member.departure_cleanup_completed');
  return rows[0]!.event;
}

async function busyComputer()
{
  const turn = { assistantId: 'personal', computerId: 'desk-personal',
    conversationId: 'private', turnId: 'turn', threadId: 'thread',
    requesterId: 'alice', task: 'chat_turn' };
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'computer-personal', type: ComputerTurnEventType.Started,
    data: turn,
  });
  await expect(deliver()).rejects.toThrow('Departure computer busy');
  expect(await history(nats.store, 'memberaudit-alice')).toEqual([]);
  expect(await history(nats.store, 'computer-personal')).toHaveLength(3);
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'computer-personal', type: ComputerTurnEventType.Closed,
    data: { ...turn, status: completedTurn },
  });
  await finish();
  const computer = await history(nats.store, 'computer-personal');
  expect(computer).toHaveLength(5);
  const suspended = computer.at(-1)!.event;
  expect(suspended.type).toBe('computer.suspended');
  const saved = await completion();
  expect(saved.data).toMatchObject({ memberId: 'alice', removalId: removal.id,
    sections: { computer: [suspended.id] } });
  await finish();
  expect(await completion()).toEqual(saved);
}
it('waits for an open turn, then suspends once and records earlier cleanup results', busyComputer);

async function computerStates(type: string)
{
  await computerEvent('personal', type);
  const before = await history(nats.store, 'computer-personal');
  await expect(deliver()).rejects.toThrow();
  await runner.run(members);
  await applyPermissions();
  if (type === computerResumed) {
    await expect(deliver()).rejects.toThrow('Departure computer busy');
    expect(await history(nats.store, 'memberaudit-alice')).toEqual([]);
  } else {
    await deliver();
    await completion();
  }
  expect(await history(nats.store, 'computer-personal')).toEqual(before);
}
const inactiveComputers = [computerSuspended, computerRetired, computerResumed];
it.each(inactiveComputers)(
  'does not suspend a computer whose latest state is %s', computerStates);

async function claimedComputer()
{
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'assistant-starting', type: AssistantEventType.Created,
    data: {
      assistantId: 'starting', kind: AssistantKind.Personal, ownerId: 'alice',
    },
  });
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'computer-starting', type: computerClaimed,
    data: {
      assistantId: 'starting', computerId: 'desk-starting', generation: 1, tokenId: 'token:fixture',
    },
  });
  await runner.run(members);
  await expect(deliver()).rejects.toThrow('Departure computer busy');
  expect(await history(nats.store, 'computer-starting')).toHaveLength(1);
  expect(await history(nats.store, 'memberaudit-alice')).toEqual([]);
}
it('leaves a newly claimed personal computer unfinished', claimedComputer);

async function lostClaim(assistantId: string)
{
  const lost = await computerEvent(assistantId, computerLost);
  const before = await history(nats.store, lost.subject);
  const [, claim] = lifecycleHandlers(nats.store);
  await claim.handle(lost, storage.db);
  const after = await history(nats.store, lost.subject);
  if (assistantId === personalAssistant) {
    expect(after).toEqual(before);
  } else {
    expect(after).toHaveLength(before.length + 1);
    expect(after.at(-1)?.event.type).toBe('computer.claimed');
  }
}
it.each(['personal', 'shared', 'other'])(
  'reclaims lost computers only for teams and current members: %s', lostClaim);

async function reorderedCompletion()
{
  const originalHead = nats.store.head.bind(nats.store);
  async function movingOtherComputer(subject?: string, deadline?: number)
  {
    expect(subject).not.toBe('computer-*');
    return originalHead(subject, deadline);
  }
  const readPosition = vi.spyOn(nats.store, 'head');
  readPosition.mockImplementation(movingOtherComputer);
  await expect(deliver()).rejects.toThrow('Departure permissions pending');
  await runner.run(members);
  await expect(deliver()).rejects.toThrow('Departure permissions pending');
  expect(await history(nats.store, 'memberaudit-alice')).toEqual([]);
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'member-returned', type: MemberEvent.Joined,
    data: {
      memberId: 'returned', role: MemberRole.Member, email: 'alice@example.test', displayName: 'Alice',
    },
  });
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'assistant-returned', type: AssistantEventType.Created,
    data: {
      assistantId: 'returned', kind: AssistantKind.Personal, ownerId: 'returned',
    },
  });
  await grant(GranteeKind.Member, 'returned');
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'computer-returned', type: computerClaimed,
    data: {
      assistantId: 'returned', computerId: 'desk-returned', generation: 1, tokenId: 'token:fixture',
    },
  });
  await computerEvent('returned', computerReady);
  const returnedComputer = await history(nats.store, 'computer-returned');
  const returned = await history(nats.store, 'assistant-returned');
  await applyPermissions();
  await runner.run(members);
  await Promise.allSettled([deliver(), deliver()]);
  await finish();
  const saved = await completion();
  const sections: Record<string, string[]> = { groups: [], grants: [], assistant: [], computer: [] };
  const sectionTypes: Record<string, string> = { 'team.member_removed': 'groups',
    'grant.revoked': 'grants', 'assistant.settings_changed': 'assistant',
    'computer.suspended': 'computer' };
  for await (const { event } of readEvents(nats.store, 1, await nats.store.head())) {
    const section = sectionTypes[event.type];
    if (section)
      sections[section]!.push(event.id);
  }
  expect(saved.data).toEqual({ memberId: 'alice', removalId: removal.id, sections });
  expect(await history(nats.store, 'assistant-returned')).toEqual(returned);
  expect(await history(nats.store, 'computer-returned')).toEqual(returnedComputer);
  expect(await auth.use('person', 'returned', 'model', 'test-model')).toMatchObject({ allowed: true });
  expect(await history(nats.store, 'computer-shared')).toHaveLength(1);
  expect(await history(nats.store, 'computer-other')).toHaveLength(1);
}
it('requires IAM receipts and saves one complete record across reordered deliveries and rejoin',
  reorderedCompletion);

async function existingRevocation(type: string)
{
  if (type === PriorRemoval.Group) {
    await appendEvent(nats.store, {
      id: `departure-${++counter}`, silo: 'test',
      subject: 'team-early', type: teamMemberRemoved,
      data: {
        teamId: 'early', memberId: 'alice', removedBy: 'owner',
      },
    });
  } else {
    await appendEvent(nats.store, {
      id: `departure-${++counter}`, silo: 'test',
      subject: grantStream(AssistantGrantResource.Model, 'test-model'), type: GrantEventType.Revoked,
      data: {
        resourceType: AssistantGrantResource.Model, resourceId: firstModel, granteeKind: GranteeKind.Member,
        granteeId: 'alice', revokedBy: 'owner',
      },
    });
  }
  await runner.run(members);
  await expect(deliver()).rejects.toThrow('Departure permissions pending');
  const end = await nats.store.head();
  for await (const { event } of readEvents(nats.store, 1, end)) {
    if (event.source !== workerSource)
      continue;
    if (auth.handler.eventTypes.includes(event.type))
      await auth.handler.handle(event, storage.db);
  }
  await runner.run(members);
  await expect(deliver()).rejects.toThrow('Departure permissions pending');
  expect(await history(nats.store, 'memberaudit-alice')).toEqual([]);
  await finish();
  await completion();
}
const priorRemovals = Object.values(PriorRemoval);
it.each(priorRemovals)(
  'requires the IAM receipt when another command already removed the %s', existingRevocation);

async function completionFailure(mode: string)
{
  await expect(deliver()).rejects.toThrow('Departure permissions pending');
  await runner.run(members);
  await applyPermissions();
  if (mode === Failure.Membership) {
    const original = nats.store.head.bind(nats.store);
    async function moved(subject?: string, deadline?: number)
    {
      const position = await original(subject, deadline);
      if (subject === removedMemberStream)
        return position + 1;
      return position;
    }
    const readPosition = vi.spyOn(nats.store, 'head');
    readPosition.mockImplementation(moved);
  } else {
    const failure = { status: AppendStatus.Unavailable, cause: new Error('Append unavailable') };
    const writeEvent = vi.spyOn(nats.store, 'append');
    writeEvent.mockResolvedValue(failure);
  }
  await expect(deliver()).rejects.toThrow();
  expect(await history(nats.store, 'memberaudit-alice')).toEqual([]);
  vi.restoreAllMocks();
  await finish();
  await completion();
}
const completionFailures = [Failure.Membership, Failure.Append];
it.each(completionFailures)(
  'does not record completion after a changed member position or failed append: %s', completionFailure);

async function confirmLostComputer()
{
  const lost = await computerEvent('personal', computerLost);
  const before = await history(nats.store, lost.subject);
  await expect(deliver()).rejects.toThrow('Departure permissions pending');
  await finish();
  const after = await history(nats.store, lost.subject);
  expect(after).toHaveLength(before.length + 1);
  expect(after.slice(0, -1)).toEqual(before);
  const confirmed = after.at(-1)!.event;
  expect(confirmed.type).toBe('computer.lost');
  expect(confirmed.data).toEqual(lost.data);
  expect(confirmed.id).toMatch(/^[a-f0-9]{64}$/u);
  const saved = await completion();
  expect(saved.data).toMatchObject({ sections: { computer: [confirmed.id] } });
  const [, claim] = lifecycleHandlers(nats.store);
  await claim.handle(lost, storage.db);
  await claim.handle(confirmed, storage.db);
  await finish();
  expect(await history(nats.store, lost.subject)).toEqual(after);
  expect(await completion()).toEqual(saved);
}
it('confirms a lost personal computer once without suspending or reclaiming it',
  confirmLostComputer);

async function pausedClaimAfterCleanup()
{
  const lost = await computerEvent('other', computerLost);
  const before = await history(nats.store, lost.subject);
  const appendCommand = nats.store.append.bind(nats.store);
  const paused = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function pauseClaim(command: Parameters<typeof appendCommand>[0])
  {
    const type = field(command.event, 'type');
    const subject = field(command.event, 'subject');
    if (type === computerClaimed && subject === lost.subject) {
      paused.resolve();
      await release.promise;
    }
    return appendCommand(command);
  }
  const pendingAppend = vi.spyOn(nats.store, 'append');
  pendingAppend.mockImplementation(pauseClaim);
  const [, claim] = lifecycleHandlers(nats.store);
  const pendingClaim = claim.handle(lost, storage.db);
  try {
    await paused.promise;
    removal = (await appendEvent(nats.store, {
      id: `departure-${++counter}`, silo: 'test',
      subject: 'member-bob', type: MemberEvent.Removed,
      data: {
        memberId: 'bob', removedBy: 'owner', reviewRevision: 'b'.repeat(64),
      },
    })).event;
    await runner.run(members);
    await expect(deliver()).rejects.toThrow('Departure permissions pending');
    await finish();
    const saved = await completion('bob');
    const completedComputer = await history(nats.store, lost.subject);
    release.resolve();
    await pendingClaim;
    const after = await history(nats.store, lost.subject);
    expect(after).toEqual(completedComputer);
    expect(after).toHaveLength(before.length + 1);
    expect(after.at(-1)?.event.type).toBe('computer.lost');
    await finish();
    expect(await completion('bob')).toEqual(saved);
    expect(await history(nats.store, lost.subject)).toEqual(after);
  } finally {
    release.resolve();
    await pendingClaim;
    pendingAppend.mockRestore();
  }
}
it('refuses a lost-computer claim paused before append until after departure cleanup completes',
  pausedClaimAfterCleanup);
