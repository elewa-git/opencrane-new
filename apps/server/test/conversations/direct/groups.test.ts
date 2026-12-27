/** @file Verify colleagues and group membership when a chat is created. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';

import { groups } from '@opencrane/projections/groups';
import { conversations } from '@opencrane/projections/conversations';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import {
  chatColleaguesSchema, chatGroupsSchema, chatGroupSnapshotSchema,
} from '@opencrane/protocol-chat-participants';
import { chatFeedSchema } from '@opencrane/protocol-chat-feed';

import { directFixture } from '../../support/conversations/sessions/direct-fixture.ts';
import {
  ActorId, Execution, AccessRole, HttpMethod, SessionFrame, SharedEvent, WorkStatus,
} from '../examples.ts';
import {
  memberCarol, memberRemoved, withoutComputer, waitingForAccess, salesTeam,
  serviceTimeoutMs, eventType, savedCommand,
} from './examples.ts';
import { ChatAccess, StartWire } from '../children/wire-examples.ts';

it('omits a departed colleague before OpenFGA applies the removal',
  colleagueRemovedBeforeSearch, serviceTimeoutMs);

/** Hide a departed colleague before OpenFGA applies the removal. */
async function colleagueRemovedBeforeSearch()
{
  const fixture = await directFixture();
  try {
    await fixture.append('member-bob', memberRemoved, {
      memberId: ActorId.Bob, removedBy: memberCarol,
    }, false);
    const request = { url: '/api/chat/colleagues', headers: fixture.headers() };
    const response = await fixture.app.inject(request);
    assert.equal(response.statusCode, 200);
    const colleagues = chatColleaguesSchema.parse(response.json());
    const rowsCheck = expect(colleagues.rows);
    rowsCheck.toEqual([{ memberId: memberCarol, displayName: memberCarol }]);
  } finally {
    await fixture.close();
  }
}

it('offers a colleague whose role change has not reached OpenFGA yet',
  colleagueWithPendingRole, serviceTimeoutMs);

/** Keep a colleague visible while their role is being updated. */
async function colleagueWithPendingRole()
{
  const fixture = await directFixture();
  try {
    await fixture.append('member-bob', SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Bob, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
        changedBy: memberCarol,
    }, false);
    const response = await fixture.app.inject({
      url: '/api/chat/colleagues', headers: fixture.headers(),
    });
    assert.equal(response.statusCode, 200);
    const colleagues = chatColleaguesSchema.parse(response.json());
    const results = expect(colleagues.rows);
    results.toContainEqual({ memberId: ActorId.Bob, displayName: ActorId.Bob });
    await fixture.create();
  } finally {
    await fixture.close();
  }
}

it('refuses session creation with an unknown assistant', unknownAssistant, serviceTimeoutMs);

/** Reject a new session for an assistant that does not exist. */
async function unknownAssistant()
{
  const fixture = await directFixture();
  try {
    const payload = { id: 'unknown-assistant', conversationId: 'unknown-assistant',
      assistantId: 'missing-assistant' };
    const request = { method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(), payload };
    const response = await fixture.app.inject(request);
    assert.equal(response.statusCode, 403);
  } finally {
    await fixture.close();
  }
}

/** Withhold the conversation until the original access facts have been applied. */
async function reportsDirectAccessApplying()
{
  const fixture = await directFixture();
  try {
    const input = { id: 'create', conversationId: StartWire.Direct, mode: StartWire.Direct,
      colleagueId: ActorId.Bob };
    const creation = {
      method: HttpMethod.Write, url: '/api/conversations', headers: fixture.headers(), payload: input,
    };
    assert.equal((await fixture.app.inject(creation)).statusCode, 200);
    const read = { url: '/api/conversations/direct/messages', headers: fixture.headers() };
    const send = { ...read, method: HttpMethod.Write, payload: { id: 'first', text: 'Hello' } };
    for (const request of [read, send]) {
      const result = await fixture.app.inject(request);
      assert.equal(result.statusCode, 425);
      const jsonCheck = expect(messageObjectSchema.parse(result.json()));
      jsonCheck.toEqual({ status: waitingForAccess });
    }
    const outsider = { ...read, headers: fixture.headers(memberCarol) };
    const missing = { ...read, url: '/api/conversations/unknown/messages' };
    for (const request of [outsider, missing]) {
      const result = await fixture.app.inject(request);
      assert.equal(result.statusCode, 403);
      const jsonCheck = expect(messageObjectSchema.parse(result.json()));
      jsonCheck.toEqual({ status: SessionFrame.Refused });
    }
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.ok(rows[0]);
    await fixture.auth.handler.handle(rows[0].event, fixture.db);
    assert.equal((await fixture.app.inject(read)).statusCode, 200);
    assert.equal((await fixture.app.inject(send)).statusCode, 200);
  } finally {
    await fixture.close();
  }
}

it('reports direct access still applying separately from a real refusal',
  reportsDirectAccessApplying, serviceTimeoutMs);

/** Refuse a member removed during the permission check for a new conversation. */
async function refusesRemovedMemberBeforeCreationPermissions()
{
  const fixture = await directFixture();
  try {
    const creation = {
      method: HttpMethod.Write, url: '/api/conversations', headers: fixture.headers(),
      payload: { id: 'create', conversationId: StartWire.Direct, mode: StartWire.Direct,
        colleagueId: ActorId.Bob },
    };
    assert.equal((await fixture.app.inject(creation)).statusCode, 200);
    await fixture.append('member-alice', memberRemoved, {
      memberId: ActorId.Alice, removedBy: memberCarol,
    }, false);
    const read = { url: '/api/conversations/direct/messages', headers: fixture.headers() };
    const result = await fixture.app.inject(read);
    assert.equal(result.statusCode, 403);
    const jsonCheck = expect(messageObjectSchema.parse(result.json()));
    jsonCheck.toEqual({ status: SessionFrame.Refused });
  } finally {
    await fixture.close();
  }
}

it('still refuses a removed member while creation permissions are applying',
  refusesRemovedMemberBeforeCreationPermissions, serviceTimeoutMs);

/** Save a named group before loading the proposed participants. */
async function seedChatGroup(fixture: Awaited<ReturnType<typeof directFixture>>)
{
  await fixture.append(salesTeam, 'team.created', {
    teamId: 'sales', name: 'Sales', createdBy: memberCarol,
  });
  for (const memberId of [ActorId.Alice, ActorId.Bob]) {
    await fixture.append(salesTeam, 'team.member_added', {
      teamId: 'sales', memberId, addedBy: memberCarol,
    });
  }
  await fixture.runner.run(groups);
  const response = await fixture.app.inject({
    url: '/api/chat/groups/sales', headers: fixture.headers(ActorId.Bob),
  });
  assert.equal(response.statusCode, 200);
  return chatGroupSnapshotSchema.parse(response.json());
}

/** List the caller’s groups and validate a proposed audience before creation. */
async function offersOwnGroups()
{
  const fixture = await directFixture();
  try {
    const snapshot = await seedChatGroup(fixture);
    const defaults = await fixture.app.inject({
      url: '/api/chat/groups', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(defaults.statusCode, 200);
    const foreign = envelope('other', 'team-foreign', 'team.created',
      { teamId: 'foreign', name: 'Private group', createdBy: memberCarol });
    await fixture.nats.seed([foreign]);
    const hidden = await fixture.app.inject({
      url: '/api/chat/groups/foreign', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(hidden.statusCode, 403);
    const bodyCheck = expect(hidden.body);
    bodyCheck.not.toContain('Private group');
    const membersCheck = expect(snapshot.members);
    membersCheck.toEqual([
      { memberId: ActorId.Alice, displayName: ActorId.Alice }, { memberId: ActorId.Bob,
        displayName: ActorId.Bob },
    ]);
    const list = await fixture.app.inject({
      url: '/api/chat/groups?q=Sales&limit=50', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(list.statusCode, 200);
    const parseCheck = expect(chatGroupsSchema.parse(list.json()));
    parseCheck.toEqual({ rows: [{ groupId: 'sales', name: 'Sales' }], next: null });
    const outsider = await fixture.app.inject({
      url: '/api/chat/groups/sales', headers: fixture.headers(memberCarol),
    });
    assert.equal(outsider.statusCode, 403);
    const bodyCheckAgain = expect(outsider.body);
    bodyCheckAgain.not.toContain(ActorId.Alice);
    const input = { id: 'group-create', conversationId: ChatAccess.Group, mode: ChatAccess.Group,
      participantIds: [ActorId.Alice, ActorId.Bob], groupId: 'sales',
        groupSnapshotPosition: snapshot.position };
    const invalidBodies = [
      { ...input, participantIds: [ActorId.Bob, ActorId.Bob] },
      { ...input, participantIds: [ActorId.Alice, memberCarol] },
      { ...input, groupSnapshotPosition: undefined },
      { ...input, assistantId: 'assistant' },
      { ...input, participantIds: overLimitParticipants() },
    ];
    for (const payload of invalidBodies) {
      const invalid = { method: HttpMethod.Write, url: '/api/conversations',
        headers: fixture.headers(ActorId.Bob), payload };
      assert.equal((await fixture.app.inject(invalid)).statusCode, 400);
    }
    const creation = { method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(memberCarol), payload: { ...input, participantIds: [ActorId.Bob,
        memberCarol] } };
    assert.equal((await fixture.app.inject(creation)).statusCode, 403);
    await fixture.append(salesTeam, 'team.member_removed', {
      teamId: 'sales', memberId: ActorId.Alice, removedBy: memberCarol,
    }, false);
    const stale = { ...creation, headers: fixture.headers(ActorId.Bob), payload: input };
    assert.equal((await fixture.app.inject(stale)).statusCode, 409);
    assert.equal(await fixture.nats.store.head('conversation-group'), 0);
    const removed = await fixture.app.inject({
      url: '/api/chat/groups/sales', headers: fixture.headers(),
    });
    assert.equal(removed.statusCode, 403);
    const invalid = await fixture.app.inject({
      url: '/api/chat/groups?limit=51', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(invalid.statusCode, 400);
  } finally {
    await fixture.close();
  }
}
it('offers only own groups and denies stale or foreign reviewed snapshots',
  offersOwnGroups, serviceTimeoutMs);

/** Reconcile a lost reply against the exact participants originally approved. */
async function recoversGroupCreation()
{
  const fixture = await directFixture();
  try {
    const snapshot = await seedChatGroup(fixture);
    const input = { id: 'group-create', conversationId: ChatAccess.Group, mode: ChatAccess.Group,
      participantIds: [ActorId.Alice, ActorId.Bob], groupId: 'sales',
        groupSnapshotPosition: snapshot.position };
    const request = { method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(ActorId.Bob), payload: input };
    const append = fixture.options.store.append.bind(fixture.options.store);

    /** Keep the saved event but simulate a lost acknowledgement. */
    async function loseReply(command: Parameters<typeof append>[0]): Promise<never>
    {
      await append(command);
      throw new Error('Lost reply');
    }
    fixture.options.store.append = loseReply;
    assert.equal((await fixture.app.inject(request)).statusCode, 503);
    fixture.options.store.append = append;
    const rows = await history(fixture.nats.store, 'conversation-group', 'test');
    assert.ok(rows[0]);
    assert.equal(rows.length, 1);
    await fixture.auth.handler.handle(rows[0].event, fixture.db);
    await fixture.append(salesTeam, 'team.member_removed', {
      teamId: 'sales', memberId: ActorId.Bob, removedBy: memberCarol,
    });
    await fixture.append(salesTeam, 'team.member_added', {
      teamId: 'sales', memberId: memberCarol, addedBy: memberCarol,
    });
    const retry = { ...request, payload: { ...input, participantIds: [ActorId.Bob, ActorId.Alice] } };
    const response = await fixture.app.inject(retry);
    assert.equal(response.statusCode, 200);
    const jsonCheck = expect(savedCommand.parse(response.json()));
    jsonCheck.toEqual({ status: WorkStatus.Appended, sequence: rows[0].sequence });
    const changed = { ...request, payload: { ...input, participantIds: [ActorId.Bob, memberCarol] } };
    assert.equal((await fixture.app.inject(changed)).statusCode, 409);
    const send = { method: HttpMethod.Write, url: '/api/conversations/group/messages',
      headers: fixture.headers(ActorId.Bob), payload: { id: 'human-group', text: 'Hello @agent' } };
    assert.equal((await fixture.app.inject(send)).statusCode, 200);
    const stop = { ...send, payload: { id: 'stop-group', stopTurnId: 'human-group' } };
    assert.equal((await fixture.app.inject(stop)).statusCode, 409);
    const execution = { ...send,
      payload: { id: 'execution-group', text: 'Hello', executionMode: Execution.MemoryFree } };
    assert.equal((await fixture.app.inject(execution)).statusCode, 409);
    await fixture.runner.run(conversations);
    const feed = await fixture.app.inject({
      url: '/api/conversations/group/messages', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(feed.statusCode, 200);
    assert.equal(chatFeedSchema.parse(feed.json()).computerState, withoutComputer);
    const list = await fixture.app.inject({
      url: '/api/conversations', headers: fixture.headers(ActorId.Bob),
    });
    const parseCheck = expect(chatListSchema.parse(list.json()).rows);
    parseCheck.toMatchObject([
      { mode: ChatAccess.Group, participantIds: [ActorId.Alice, ActorId.Bob], createdBy: ActorId.Bob },
    ]);
    const outsider = await fixture.app.inject({
      url: '/api/conversations/group/messages', headers: fixture.headers(memberCarol),
    });
    assert.equal(outsider.statusCode, 403);
    const saved = await history(fixture.nats.store, 'conversation-group', 'test');
    const mapCheck = expect(saved.map(eventType));
    mapCheck.toEqual([SharedEvent.ConversationCreated, SharedEvent.MessagePosted]);
  } finally {
    await fixture.close();
  }
}
it('keeps a lost creation reply tied to the reviewed audience for a member without an assistant',
  recoversGroupCreation, serviceTimeoutMs);

/** Give Server more distinct member ids than the participant limit allows. */
function overLimitParticipants()
{
  const members: string[] = [];
  const excessiveSize = 98;
  for (let index = 0; index < excessiveSize; index++)
    members.push(`person-${index}`);
  return members;
}

/** Keep missing, removed and foreign memberships indistinguishable. */
async function refusesForeignAndUnknownGroupMembers()
{
  const fixture = await directFixture();
  try {
    const foreignMember = envelope('other', 'member-foreign', SharedEvent.MemberJoined, {
      memberId: 'foreign', invitationId: 'invite-foreign', email: 'foreign@example.test',
      displayName: 'Foreign member', role: AccessRole.Member,
    });
    await fixture.nats.seed([foreignMember]);
    await fixture.append('member-carol', memberRemoved, {
      memberId: memberCarol, removedBy: ActorId.Alice,
    }, false);
    for (const memberId of ['missing', 'foreign', memberCarol]) {
      const conversationId = `refused-${memberId}`;
      const payload = { id: conversationId, conversationId, mode: ChatAccess.Group,
        participantIds: [ActorId.Alice, memberId] };
      const request = { method: HttpMethod.Write, url: '/api/conversations',
        headers: fixture.headers(), payload };
      const response = await fixture.app.inject(request);
      const saved = await history(fixture.nats.store, `conversation-${conversationId}`, 'test');
      const savedCheck = expect(saved);
      savedCheck.toEqual([]);
      assert.equal(response.statusCode, 403);
      const jsonCheck = expect(messageObjectSchema.parse(response.json()));
      jsonCheck.toEqual({ status: SessionFrame.Refused });
    }
  } finally {
    await fixture.close();
  }
}
it('gives foreign, unknown and removed group members the same generic refusal',
  refusesForeignAndUnknownGroupMembers, serviceTimeoutMs);

/** Reject a participant who left the group after it was reviewed. */
async function refusesDepartedGroupParticipant()
{
  const fixture = await directFixture();
  try {
    // Leave IAM unchanged to prove that saved removal events decide membership.
    await fixture.append('member-bob', memberRemoved, {
      memberId: ActorId.Bob, removedBy: memberCarol,
    }, false);
    const payload = { id: 'departed', conversationId: 'departed', mode: ChatAccess.Group,
      participantIds: [ActorId.Alice, ActorId.Bob] };
    const request = { method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(), payload };
    const response = await fixture.app.inject(request);
    const saved = await history(fixture.nats.store, 'conversation-departed', 'test');
    const savedCheck = expect(saved);
    savedCheck.toEqual([]);
    assert.equal(response.statusCode, 403);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: SessionFrame.Refused });
  } finally {
    await fixture.close();
  }
}
it('refuses a departed selected member when group creation has no group association',
  refusesDepartedGroupParticipant, serviceTimeoutMs);

/** Require a fresh snapshot even if the group still contains the same people. */
async function refusesChangedSnapshotPosition()
{
  const fixture = await directFixture();
  try {
    const snapshot = await seedChatGroup(fixture);
    await fixture.append(salesTeam, 'team.member_removed', {
      teamId: 'sales', memberId: ActorId.Alice, removedBy: memberCarol,
    });
    await fixture.append(salesTeam, 'team.member_added', {
      teamId: 'sales', memberId: ActorId.Alice, addedBy: memberCarol,
    });
    const current = await readCurrentSnapshot();
    const membersCheck = expect(current.members);
    membersCheck.toEqual(snapshot.members);
    const savedPosition = expect(current.position);
    savedPosition.toBeGreaterThan(snapshot.position);
    const payload = { id: 'position-only', conversationId: 'position-only', mode: ChatAccess.Group,
      participantIds: [ActorId.Alice, ActorId.Bob], groupId: 'sales',
      groupSnapshotPosition: snapshot.position };
    const request = { method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(ActorId.Bob), payload };
    const response = await fixture.app.inject(request);
    const saved = await history(fixture.nats.store, 'conversation-position-only', 'test');
    const savedCheck = expect(saved);
    savedCheck.toEqual([]);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: SessionFrame.Refused });
  } finally {
    await fixture.close();
  }

  /** Load the group and its exact position for the proposed audience. */
  async function readCurrentSnapshot()
  {
    const request = { url: '/api/chat/groups/sales', headers: fixture.headers(ActorId.Bob) };
    const response = await fixture.app.inject(request);
    assert.equal(response.statusCode, 200);
    return chatGroupSnapshotSchema.parse(response.json());
  }
}
it('refuses a changed snapshot position even when the reviewed audience is unchanged',
  refusesChangedSnapshotPosition, serviceTimeoutMs);

/** Check the submitted participants independently of the saved position. */
async function refusesChangedSnapshotAudience()
{
  const fixture = await directFixture();
  try {
    const snapshot = await seedChatGroup(fixture);
    const payload = { id: 'audience-only', conversationId: 'audience-only', mode: ChatAccess.Group,
      participantIds: [ActorId.Bob, memberCarol], groupId: 'sales',
      groupSnapshotPosition: snapshot.position };
    const request = { method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(ActorId.Bob), payload };
    const response = await fixture.app.inject(request);
    const saved = await history(fixture.nats.store, 'conversation-audience-only', 'test');
    const savedCheck = expect(saved);
    savedCheck.toEqual([]);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: SessionFrame.Refused });
  } finally {
    await fixture.close();
  }
}
it('refuses a changed reviewed audience even when the snapshot position matches',
  refusesChangedSnapshotAudience, serviceTimeoutMs);

/** Reject a change between reviewing the audience and starting the write check. */
async function refusesGroupChangeBeforeWriteCheck()
{
  const fixture = await directFixture();
  const originalHead = fixture.options.store.head.bind(fixture.options.store);
  let changed = false;

  /** Change group membership as the write check begins. */
  async function changeBeforeWriteCheck(subject?: string, deadline?: number)
  {
    if (subject === undefined && !changed) {
      changed = true;
      // Change the group after its snapshot read but before the write check starts.
      await fixture.append(salesTeam, 'team.member_removed', {
        teamId: 'sales', memberId: ActorId.Alice, removedBy: memberCarol,
      }, false);
    }
    return originalHead(subject, deadline);
  }
  try {
    const snapshot = await seedChatGroup(fixture);
    fixture.options.store.head = changeBeforeWriteCheck;
    const payload = { id: 'snapshot-race', conversationId: 'snapshot-race', mode: ChatAccess.Group,
      participantIds: [ActorId.Alice, ActorId.Bob], groupId: 'sales',
      groupSnapshotPosition: snapshot.position };
    const request = { method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(ActorId.Bob), payload };
    const response = await fixture.app.inject(request);
    assert.equal(changed, true);
    const saved = await history(fixture.nats.store, 'conversation-snapshot-race', 'test');
    const savedCheck = expect(saved);
    savedCheck.toEqual([]);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: SessionFrame.Refused });
  } finally {
    fixture.options.store.head = originalHead;
    await fixture.close();
  }
}
it('refuses a group change between the creation snapshot read and the write check',
  refusesGroupChangeBeforeWriteCheck, serviceTimeoutMs);

/** Reject a write when a group changes after its position has been checked. */
async function refusesGroupChangeDuringWriteCheck()
{
  const fixture = await directFixture();
  const originalHead = fixture.options.store.head.bind(fixture.options.store);
  let changed = false;

  /** Return the earlier position so the final access check must see the change. */
  async function changeAfterPositionRead(subject?: string, deadline?: number)
  {
    const position = await originalHead(subject, deadline);
    if (subject === salesTeam && !changed) {
      changed = true;
      // Return the old position so the last access check must catch the change.
      await fixture.append(salesTeam, 'team.member_removed', {
        teamId: 'sales', memberId: ActorId.Alice, removedBy: memberCarol,
      }, false);
    }
    return position;
  }
  try {
    const snapshot = await seedChatGroup(fixture);
    fixture.options.store.head = changeAfterPositionRead;
    const payload = { id: 'write-race', conversationId: 'write-race', mode: ChatAccess.Group,
      participantIds: [ActorId.Alice, ActorId.Bob], groupId: 'sales',
      groupSnapshotPosition: snapshot.position };
    const request = { method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(ActorId.Bob), payload };
    const response = await fixture.app.inject(request);
    assert.equal(changed, true);
    const saved = await history(fixture.nats.store, 'conversation-write-race', 'test');
    const savedCheck = expect(saved);
    savedCheck.toEqual([]);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: SessionFrame.Refused });
  } finally {
    fixture.options.store.head = originalHead;
    await fixture.close();
  }
}
it('refuses a group change after its position was read during the write check',
  refusesGroupChangeDuringWriteCheck, serviceTimeoutMs);
