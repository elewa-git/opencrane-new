/** @file Check departure cleanup, retries and isolation after a member returns. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { openfga } from '@opencrane/authz/testing';
import { field, history, lifecycleHandlers } from '@opencrane/computers-lifecycle';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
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
import { HandlerRuntime } from '@opencrane/handlers/queue';
import { modelGrantHandler } from '@opencrane/models/model-grants';
import { createLogger } from '@opencrane/observability';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { members } from '@opencrane/projections/members';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { ProjectionRunner, readEvents } from '@opencrane/projections/runner';
import { database } from '@opencrane/projections/testing';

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
  const subscriptions = expect(dispatcherHandlerNames({}));
  subscriptions.toContain('cleanup-departure');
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
  const firstDelivery = expect(deliver());
  await firstDelivery.rejects.toThrow('Departure permissions pending');
  const removals: EventEnvelope['data'][] = [];
  const revocations: EventEnvelope['data'][] = [];
  for await (const row of readEvents(nats.store, 1, await nats.store.head())) {
    if (row.event.type === teamMemberRemoved)
      removals.push(row.event.data);
    if (row.event.type === GrantEventType.Revoked)
      revocations.push(row.event.data);
  }
  const removedGroups = expect(removals);
  removedGroups.toEqual([
    { teamId: 'early', memberId: 'alice', removedBy: 'opencrane-worker' },
    { teamId: 'late', memberId: 'alice', removedBy: 'opencrane-worker' },
  ]);
  const revokedCount = expect(revocations);
  revokedCount.toHaveLength(3);
  const revokedSubjects = expect(revocations);
  revokedSubjects.toEqual(expect.arrayContaining([
    expect.objectContaining({ granteeKind: GranteeKind.Member, granteeId: 'alice' }),
    expect.objectContaining({ granteeKind: GranteeKind.Assistant, granteeId: 'personal' }),
  ]));
  const personal = await history(nats.store, 'assistant-personal');
  const personalStatus = expect(personal.at(-1)?.event.data);
  personalStatus.toEqual({ assistantId: 'personal',
    active: false, changedFields: ['active'], changedBy: 'opencrane-worker' });
  const sharedStatus = expect(await history(nats.store, 'assistant-shared'));
  sharedStatus.toHaveLength(1);
  const otherStatus = expect(await history(nats.store, 'assistant-other'));
  otherStatus.toHaveLength(1);
  const computerEvents = expect(await history(nats.store, 'computer-*'));
  computerEvents.toHaveLength(5);
  const connectionEvents = expect(await history(nats.store, 'connection-*'));
  connectionEvents.toHaveLength(1);
  const pendingAudit = expect(await history(nats.store, 'memberaudit-*'));
  pendingAudit.toEqual([]);
  await finish();
  const aliceAccess = expect(await auth.team('alice', 'late'));
  aliceAccess.toMatchObject({ allowed: false });
  const bobAccess = expect(await auth.team('bob', 'late'));
  bobAccess.toMatchObject({ allowed: true });
  const personalAccess = expect(await auth.use('assistant', 'personal', 'model', 'test-model'));
  personalAccess
    .toMatchObject({ allowed: false });
  const sharedAccess = expect(await auth.use('assistant', 'shared', 'model', 'test-model'));
  sharedAccess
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
  const completionReceipt = expect((await nats.store.append(command)).status);
  completionReceipt.toBe('appended');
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
      const activePermission = expect(permission.allowed);
      activePermission.toBe(true);
      grants.push(grant);
    }
  }
  const grantCount = expect(grants);
  grantCount.toHaveLength(4);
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
  const initialDelivery = expect(deliver());
  await initialDelivery.rejects.toThrow('Departure permissions pending');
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
    const savedRevocation = expect(revocation, `Saved revocation for ${grant.granteeKind} ${grant.resourceType}`);
    savedRevocation
      .toBeDefined();
    revocationIds.push(revocation!.event.id);
    const appliedToPermissions = expect(await auth.applied(revocation!.event.id));
    appliedToPermissions.toBe(true);
    const identityKind = permissionIdentity(grant.granteeKind);
    const permission = await auth.use(identityKind, grant.granteeId,
      grant.resourceType, grant.resourceId);
    const deniedPermission = expect(permission.allowed, `Revoked ${grant.granteeKind} ${grant.resourceType}`);
    deniedPermission.toBe(false);
  }
  const saved = await completion('welcome');
  const completed = departureCleanupCompletedSchema.parse(saved.data);
  const grantSection = expect(completed.sections.grants);
  grantSection.toEqual(expect.arrayContaining(revocationIds));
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
  const lostReply = expect(deliver());
  await lostReply.rejects.toThrow('Reply lost');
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
  const postRetryPosition = expect(await nats.store.head());
  postRetryPosition.toBe(saved + 1);
  const outcomes: EventEnvelope[] = [];
  for await (const row of readEvents(nats.store, 1, saved)) {
    if (row.event.source !== workerSource)
      continue;
    const eventName = expect(row.event.id);
    eventName.toMatch(/^[a-f0-9]{64}$/u);
    const commandId = expect(row.event.commandId);
    commandId.toBe(row.event.id);
    const eventTime = expect(row.event.time);
    eventTime.toBe('2026-10-13T12:00:00.000Z');
    outcomes.push(row.event);
  }
  const outcomeCount = expect(outcomes);
  outcomeCount.toHaveLength(5);
  const uniqueOutcomes = expect(new Set(outcomes.map(eventId)).size);
  uniqueOutcomes.toBe(5);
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
  const unavailableDelivery = expect(deliver());
  await unavailableDelivery.rejects.toThrow();
  const unchangedLog = expect(await nats.reader.head());
  unchangedLog.toBe(before);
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
  const oldPosition = expect(await nats.store.head());
  oldPosition.toBe(before);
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
  const reviewedPosition = expect(await nats.store.head());
  reviewedPosition.toBe(before + 2);
  removal = { ...removal, id: 'not-saved', data: {
    memberId: 'alice', removedBy: 'owner', reviewRevision: 'b'.repeat(64),
  } };
  const missingRemoval = expect(deliver());
  await missingRemoval.rejects.toThrow('Departure removal was not saved');
  const noSecondChange = expect(await nats.store.head());
  noSecondChange.toBe(before + 2);
}
it('ignores an old unreviewed removal after later events and refuses an unsaved departure',
  oldRemoval);

async function replayAndUpgrade()
{
  const before = await nats.store.head();
  await runner.rebuild(members);
  const rebuildPosition = expect(await nats.store.head());
  rebuildPosition.toBe(before);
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
  const handlerSelection = expect(preview.stdout);
  handlerSelection.toContain('cleanup-departure');
  const subscribedEvent = expect(preview.stdout);
  subscribedEvent.toContain('member.removed');
  const previewPosition = expect(await nats.store.head());
  previewPosition.toBe(before);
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
  const singleRecord = expect(rows);
  singleRecord.toHaveLength(1);
  const completionType = expect(rows[0]?.event.type);
  completionType.toBe('member.departure_cleanup_completed');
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
  const activeTurn = expect(deliver());
  await activeTurn.rejects.toThrow('Departure computer busy');
  const noEarlyCompletion = expect(await history(nats.store, 'memberaudit-alice'));
  noEarlyCompletion.toEqual([]);
  const initialEvents = expect(await history(nats.store, 'computer-personal'));
  initialEvents.toHaveLength(3);
  await appendEvent(nats.store, {
    id: `departure-${++counter}`, silo: 'test',
    subject: 'computer-personal', type: ComputerTurnEventType.Closed,
    data: { ...turn, status: completedTurn },
  });
  await finish();
  const computer = await history(nats.store, 'computer-personal');
  const finalEvents = expect(computer);
  finalEvents.toHaveLength(5);
  const suspended = computer.at(-1)!.event;
  const latestChange = expect(suspended.type);
  latestChange.toBe('computer.suspended');
  const saved = await completion();
  const completedData = expect(saved.data);
  completedData.toMatchObject({ memberId: 'alice', removalId: removal.id,
    sections: { computer: [suspended.id] } });
  await finish();
  const repeatedCompletion = expect(await completion());
  repeatedCompletion.toEqual(saved);
}
it('waits for an open turn, then suspends once and records earlier cleanup results', busyComputer);

async function computerStates(type: string)
{
  await computerEvent('personal', type);
  const before = await history(nats.store, 'computer-personal');
  const initialDelivery = expect(deliver());
  await initialDelivery.rejects.toThrow();
  await runner.run(members);
  await applyPermissions();
  if (type === computerResumed) {
    const resumedTurn = expect(deliver());
    await resumedTurn.rejects.toThrow('Departure computer busy');
    const noEarlyCompletion = expect(await history(nats.store, 'memberaudit-alice'));
    noEarlyCompletion.toEqual([]);
  } else {
    await deliver();
    await completion();
  }
  const noSecondSuspension = expect(await history(nats.store, 'computer-personal'));
  noSecondSuspension.toEqual(before);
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
  const launchInProgress = expect(deliver());
  await launchInProgress.rejects.toThrow('Departure computer busy');
  const unchangedClaim = expect(await history(nats.store, 'computer-starting'));
  unchangedClaim.toHaveLength(1);
  const noCompletion = expect(await history(nats.store, 'memberaudit-alice'));
  noCompletion.toEqual([]);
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
    const noNewClaim = expect(after);
    noNewClaim.toEqual(before);
  } else {
    const replacementCount = expect(after);
    replacementCount.toHaveLength(before.length + 1);
    const replacementType = expect(after.at(-1)?.event.type);
    replacementType.toBe('computer.claimed');
  }
}
it.each(['personal', 'shared', 'other'])(
  'reclaims lost computers only for teams and current members: %s', lostClaim);

async function reorderedCompletion()
{
  const originalHead = nats.store.head.bind(nats.store);
  async function movingOtherComputer(subject?: string, deadline?: number)
  {
    const specificSubject = expect(subject);
    specificSubject.not.toBe('computer-*');
    return originalHead(subject, deadline);
  }
  const readPosition = vi.spyOn(nats.store, 'head');
  readPosition.mockImplementation(movingOtherComputer);
  const firstDelivery = expect(deliver());
  await firstDelivery.rejects.toThrow('Departure permissions pending');
  await runner.run(members);
  const secondDelivery = expect(deliver());
  await secondDelivery.rejects.toThrow('Departure permissions pending');
  const noEarlyCompletion = expect(await history(nats.store, 'memberaudit-alice'));
  noEarlyCompletion.toEqual([]);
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
  const recordedSections = expect(saved.data);
  recordedSections.toEqual({ memberId: 'alice', removalId: removal.id, sections });
  const newAssistant = expect(await history(nats.store, 'assistant-returned'));
  newAssistant.toEqual(returned);
  const newComputer = expect(await history(nats.store, 'computer-returned'));
  newComputer.toEqual(returnedComputer);
  const newPermission = expect(await auth.use('person', 'returned', 'model', 'test-model'));
  newPermission.toMatchObject({ allowed: true });
  const unchangedShared = expect(await history(nats.store, 'computer-shared'));
  unchangedShared.toHaveLength(1);
  const unchangedOther = expect(await history(nats.store, 'computer-other'));
  unchangedOther.toHaveLength(1);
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
  const firstDelivery = expect(deliver());
  await firstDelivery.rejects.toThrow('Departure permissions pending');
  const end = await nats.store.head();
  for await (const { event } of readEvents(nats.store, 1, end)) {
    if (event.source !== workerSource)
      continue;
    if (auth.handler.eventTypes.includes(event.type))
      await auth.handler.handle(event, storage.db);
  }
  await runner.run(members);
  const unconfirmedChanges = expect(deliver());
  await unconfirmedChanges.rejects.toThrow('Departure permissions pending');
  const noEarlyCompletion = expect(await history(nats.store, 'memberaudit-alice'));
  noEarlyCompletion.toEqual([]);
  await finish();
  await completion();
}
const priorRemovals = Object.values(PriorRemoval);
it.each(priorRemovals)(
  'requires the IAM receipt when another command already removed the %s', existingRevocation);

async function completionFailure(mode: string)
{
  const firstDelivery = expect(deliver());
  await firstDelivery.rejects.toThrow('Departure permissions pending');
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
  const failedCompletion = expect(deliver());
  await failedCompletion.rejects.toThrow();
  const noCompletion = expect(await history(nats.store, 'memberaudit-alice'));
  noCompletion.toEqual([]);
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
  const firstDelivery = expect(deliver());
  await firstDelivery.rejects.toThrow('Departure permissions pending');
  await finish();
  const after = await history(nats.store, lost.subject);
  const confirmationCount = expect(after);
  confirmationCount.toHaveLength(before.length + 1);
  const previousEvents = expect(after.slice(0, -1));
  previousEvents.toEqual(before);
  const confirmed = after.at(-1)!.event;
  const repeatedLoss = expect(confirmed.type);
  repeatedLoss.toBe('computer.lost');
  const retainedData = expect(confirmed.data);
  retainedData.toEqual(lost.data);
  const confirmationId = expect(confirmed.id);
  confirmationId.toMatch(/^[a-f0-9]{64}$/u);
  const saved = await completion();
  const confirmationReference = expect(saved.data);
  confirmationReference.toMatchObject({ sections: { computer: [confirmed.id] } });
  const [, claim] = lifecycleHandlers(nats.store);
  await claim.handle(lost, storage.db);
  await claim.handle(confirmed, storage.db);
  await finish();
  const noReplacementClaim = expect(await history(nats.store, lost.subject));
  noReplacementClaim.toEqual(after);
  const repeatedCompletion = expect(await completion());
  repeatedCompletion.toEqual(saved);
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
    const firstDelivery = expect(deliver());
    await firstDelivery.rejects.toThrow('Departure permissions pending');
    await finish();
    const saved = await completion('bob');
    const completedComputer = await history(nats.store, lost.subject);
    release.resolve();
    await pendingClaim;
    const after = await history(nats.store, lost.subject);
    const refusedClaim = expect(after);
    refusedClaim.toEqual(completedComputer);
    const confirmationCount = expect(after);
    confirmationCount.toHaveLength(before.length + 1);
    const confirmationType = expect(after.at(-1)?.event.type);
    confirmationType.toBe('computer.lost');
    await finish();
    const repeatedCompletion = expect(await completion('bob'));
    repeatedCompletion.toEqual(saved);
    const unchangedLog = expect(await history(nats.store, lost.subject));
    unchangedLog.toEqual(after);
  } finally {
    release.resolve();
    await pendingClaim;
    pendingAppend.mockRestore();
  }
}
it('refuses a lost-computer claim paused before append until after departure cleanup completes',
  pausedClaimAfterCleanup);
