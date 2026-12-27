/** @file Check closing a chat and recovering private read and archive choices. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { conversations } from '@opencrane/projections/conversations';
import { history } from '@opencrane/event-store/event-history';
import type { chatStateCommandSchema } from '@opencrane/protocol-conversations-list/preferences';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import { chatParticipantsSchema } from '@opencrane/protocol-chat-participants';
import { chatFeedSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';

import { buildServer } from '../../../src/server.ts';
import { directFixture } from '../../support/conversations/sessions/direct-fixture.ts';
import {
  ActorId, HttpMethod, AssistantKind, SessionContext, SharedEvent, WorkStatus,
} from '../examples.ts';
import {
  memberCarol, memberRemoved, archiveEvent, closedChat, addParticipant,
  removeParticipant, leaveGroup, archiveChoice, readChoice, salesTeam, serviceTimeoutMs,
  savedCommand,
} from './examples.ts';
import {
  ChatAccess, StartWire, ChatEvent, Reply,
} from '../children/wire-examples.ts';

type StateCommand = z.input<typeof chatStateCommandSchema>;

/** Submit a private archive or read choice as the signed-in member. */
async function saveState(fixture: Awaited<ReturnType<typeof directFixture>>,
  payload: StateCommand, memberId: string = ActorId.Alice)
{
  const request = { method: HttpMethod.Write, url: '/api/conversations/direct/state',
    headers: fixture.headers(memberId), payload };
  return fixture.app.inject(request);
}

/** Ask Server to close the direct chat with a caller-supplied command id. */
async function closeChat(fixture: Awaited<ReturnType<typeof directFixture>>,
  commandId: string, memberId: string = ActorId.Alice)
{
  return fixture.app.inject({ method: 'POST', url: '/api/conversations/direct/close',
    headers: fixture.headers(memberId), payload: { id: commandId } });
}

/** Identify the saved close when two members submit the same command. */
function isSavedClose(row: StoredEvent)
{
  return row.event.type === ChatEvent.Closed;
}

/** Check whether a new message was accepted after the close. */
function isPostedMessage(row: StoredEvent)
{
  return row.event.type === SharedEvent.MessagePosted;
}

/** Locate the close in the feed returned to another participant. */
function isCloseRow(row: ChatRow)
{
  return row.type === ChatEvent.Closed;
}

/** Count the sessions the signed-in member can close. */
function canClose(row: ChatConversation)
{
  return row.canClose;
}

/** Check who can close direct and group chats before and after content replay. */
async function publicClosePermissions()
{
  for (const mode of [StartWire.Direct, ChatAccess.Group]) {
    const fixture = await directFixture();
    try {
      await fixture.create(mode);
      const creatorList = await fixture.app.inject({ url: '/api/conversations',
        headers: fixture.headers() });
      assert.equal(chatListSchema.parse(creatorList.json()).rows[0]?.canClose, true);
      const memberList = await fixture.app.inject({ url: '/api/conversations',
        headers: fixture.headers(ActorId.Bob) });
      assert.equal(chatListSchema.parse(memberList.json()).rows[0]?.canClose, mode === StartWire.Direct);
      const stranger = await closeChat(fixture, 'stranger-close', memberCarol);
      assert.equal(stranger.statusCode, 403);
      const nonCreator = await closeChat(fixture, 'member-close', ActorId.Bob);
      if (mode === ChatAccess.Group) {
        assert.equal(nonCreator.statusCode, 403);
        assert.equal((await closeChat(fixture, 'creator-close')).statusCode, 200);
      } else {
        assert.equal(nonCreator.statusCode, 200);
      }
      const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
      assert.equal(rows.filter(isSavedClose).length, 1);
      await fixture.runner.run(conversations);
      for (const memberId of [ActorId.Alice, ActorId.Bob]) {
        const savedHistory = await fixture.app.inject({
          url: '/api/conversations/direct/messages', headers: fixture.headers(memberId),
        });
        assert.equal(savedHistory.statusCode, 200);
        const feed = chatFeedSchema.parse(savedHistory.json());
        const closeRow = feed.rows.find(isCloseRow);
        const dataCheck = expect(closeRow?.data);
        dataCheck.toMatchObject({ conversationId: StartWire.Direct,
          closedBy: mode === ChatAccess.Group ? ActorId.Alice : ActorId.Bob });
      }
      const send = await fixture.app.inject({ method: 'POST',
        url: '/api/conversations/direct/messages', headers: fixture.headers(),
        payload: { id: 'late-send', text: 'Must stay out' } });
      assert.equal(send.statusCode, 409);
    } finally {
      await fixture.close();
    }
  }
}
it('lets direct participants and the group creator close, then refuses later content',
  publicClosePermissions, serviceTimeoutMs);

/** Confirm an earlier close after a lost reply and a projection rebuild. */
async function closeRetryAndStatus()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    const append = fixture.nats.store.append.bind(fixture.nats.store);

    /** Keep the saved event but simulate a lost acknowledgement. */
    async function loseReply(command: Parameters<typeof append>[0])
    {
      await append(command);
      return { status: Reply.Unavailable, cause: new Error('Lost reply') };
    }
    const lost = vi.spyOn(fixture.nats.store, 'append');
    lost.mockImplementationOnce(loseReply);
    assert.equal((await closeChat(fixture, 'first-close')).statusCode, 503);
    lost.mockRestore();
    const status = await fixture.app.inject({
      url: '/api/conversations/direct/changes/first-close', headers: fixture.headers(),
    });
    const confirmed = chatChangeSchema.parse(status.json());
    const jsonCheck = expect(confirmed);
    jsonCheck.toMatchObject({ status: WorkStatus.Appended, type: ChatEvent.Closed });
    const retry = await closeChat(fixture, 'first-close');
    const jsonCheckAgain = expect(appendReceiptSchema.parse(retry.json()));
    jsonCheckAgain.toMatchObject({ status: WorkStatus.Appended,
      sequence: confirmed.sequence });
    const second = await closeChat(fixture, 'second-close', ActorId.Bob);
    const secondReply = expect(appendReceiptSchema.parse(second.json()));
    secondReply.toMatchObject({ status: WorkStatus.Appended,
      sequence: confirmed.sequence });
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.equal(rows.filter(isSavedClose).length, 1);
    const beforeRebuild = await fixture.nats.store.head();
    await fixture.runner.rebuild(conversations);
    assert.equal(await fixture.nats.store.head(), beforeRebuild);
    const list = await fixture.app.inject({ url: '/api/conversations',
      headers: fixture.headers() });
    const parseCheck = expect(chatListSchema.parse(list.json()).rows[0]);
    parseCheck.toMatchObject({
      status: closedChat, canClose: false,
    });
    const settled = await fixture.app.inject({
      url: '/api/conversations/direct/changes/first-close', headers: fixture.headers(),
    });
    const settledReply = expect(chatChangeSchema.parse(settled.json()));
    settledReply.toMatchObject({ status: WorkStatus.Appended,
      projection: { content: 'current' } });
    const foreign = await fixture.app.inject({
      url: '/api/conversations/direct/changes/first-close', headers: fixture.headers(memberCarol),
    });
    assert.equal(foreign.statusCode, 403);
    await fixture.append('member-bob', memberRemoved, {
      memberId: ActorId.Bob, removedBy: memberCarol,
    }, false);
    const removed = await fixture.app.inject({
      url: '/api/conversations/direct/changes/first-close', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(removed.statusCode, 403);
  } finally {
    await fixture.close();
  }
}
it('recovers the saved close after a lost reply and converges on the first close',
  closeRetryAndStatus, serviceTimeoutMs);

/** Confirm simultaneous requests to close the same personal session. */
async function personalCloseAndConcurrentCommands()
{
  const fixture = await directFixture();
  try {
    await fixture.append('conversation-direct', SharedEvent.ConversationCreated, {
      conversationId: StartWire.Direct, mode: SessionContext.Agent, createdBy: ActorId.Alice,
      assistantId: 'assistant',
    });
    await fixture.append('conversation-other', SharedEvent.ConversationCreated, {
      conversationId: 'other', mode: SessionContext.Agent, createdBy: ActorId.Alice,
      assistantId: 'assistant',
    });
    await fixture.runner.run(conversations);
    const requesterList = await fixture.app.inject({ url: '/api/conversations',
      headers: fixture.headers() });
    const requesterRows = chatListSchema.parse(requesterList.json()).rows;
    assert.equal(requesterRows.filter(canClose).length, 2);
    assert.equal((await closeChat(fixture, 'foreign-close', ActorId.Bob)).statusCode, 403);
    const commands = [closeChat(fixture, 'alice-close'), closeChat(fixture, 'other-close')];
    const replies = await Promise.all(commands);
    const [first, second] = replies;
    assert.ok(first);
    assert.ok(second);
    const firstReply = savedCommand.parse(first.json());
    const jsonCheck = expect(firstReply);
    jsonCheck.toMatchObject({ status: WorkStatus.Appended });
    const jsonCheckAgain = expect(savedCommand.parse(second.json()));
    jsonCheckAgain.toMatchObject(firstReply);
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.equal(rows.filter(isSavedClose).length, 1);
    const other = await fixture.app.inject({ url: '/api/conversations/other/messages',
      headers: fixture.headers() });
    assert.equal(other.statusCode, 200);
  } finally {
    await fixture.close();
  }
}
it('lets only the requester close a personal session and keeps another session open',
  personalCloseAndConcurrentCommands, serviceTimeoutMs);

/** Keep the right to close a shared assistant session with the requester. */
async function sharedSessionRequesterOnly()
{
  const fixture = await directFixture();
  try {
    await fixture.append(salesTeam, 'team.created', {
      teamId: 'sales', name: 'Sales', createdBy: memberCarol,
    });
    for (const memberId of [ActorId.Alice, ActorId.Bob]) {
      await fixture.append(salesTeam, 'team.member_added', {
        teamId: 'sales', memberId, addedBy: memberCarol,
      });
    }
    await fixture.append('assistant-shared', SharedEvent.AssistantCreated, {
      assistantId: 'shared', ownerId: 'sales', kind: AssistantKind.Team, payingGroupId: 'sales',
    });
    await fixture.append('conversation-direct', SharedEvent.ConversationCreated, {
      conversationId: StartWire.Direct, mode: SessionContext.Agent, createdBy: ActorId.Alice,
      assistantId: 'shared', payingGroupId: 'sales',
    });
    await fixture.runner.run(conversations);
    assert.equal((await closeChat(fixture, 'other-member', ActorId.Bob)).statusCode, 403);
    assert.equal((await closeChat(fixture, 'requester')).statusCode, 200);
  } finally {
    await fixture.close();
  }
}
it('keeps a shared assistant session private to its requester',
  sharedSessionRequesterOnly, serviceTimeoutMs);

/** Race a post against a close and check the order of saved messages. */
async function closeRaceKeepsLaterTextOut()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    const send = fixture.app.inject({ method: 'POST',
      url: '/api/conversations/direct/messages', headers: fixture.headers(),
      payload: { id: 'racing-send', text: 'Race message' } });
    const close = closeChat(fixture, 'racing-close', ActorId.Bob);
    await Promise.all([send, close]);
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    const closeIndex = rows.findIndex(isSavedClose);
    assert.ok(closeIndex > 0);
    const afterClose = rows.slice(closeIndex + 1);
    assert.equal(afterClose.some(isPostedMessage), false);
  } finally {
    await fixture.close();
  }
}
it('orders a racing send before close or refuses it', closeRaceKeepsLaterTextOut, serviceTimeoutMs);

/** Reject a forged close and a request made after membership ends. */
async function refusesForgedAndRemovedClosers()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    const forged = await fixture.app.inject({ method: 'POST',
      url: '/api/conversations/direct/close', headers: fixture.headers(ActorId.Bob),
      payload: { id: 'forged-close', closedBy: ActorId.Alice } });
    assert.equal(forged.statusCode, 400);
    await fixture.append('member-bob', memberRemoved, {
      memberId: ActorId.Bob, removedBy: memberCarol,
    }, false);
    assert.equal((await closeChat(fixture, 'removed-close', ActorId.Bob)).statusCode, 403);
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.equal(rows.length, 1);
  } finally {
    await fixture.close();
  }
}
it('refuses forged close data and a removed member', refusesForgedAndRemovedClosers, serviceTimeoutMs);

/** Keep the group closed while its content projection catches up. */
async function closedGroupCannotReadd()
{
  const fixture = await directFixture();
  try {
    await fixture.create(ChatAccess.Group);
    assert.equal((await closeChat(fixture, 'group-close')).statusCode, 200);
    const participants = await fixture.app.inject({
      url: '/api/conversations/direct/participants', headers: fixture.headers(),
    });
    assert.equal(participants.statusCode, 200);
    const accessPosition = chatParticipantsSchema.parse(participants.json()).accessPosition;
    const add = await fixture.app.inject({ method: 'POST',
      url: '/api/conversations/direct/participants', headers: fixture.headers(),
      payload: { id: 'late-add', action: addParticipant, participantId: memberCarol,
        expectedAccessPosition: accessPosition } });
    assert.equal(add.statusCode, 409);
    assert.equal(await fixture.nats.store.head('participation-direct'), 0);
  } finally {
    await fixture.close();
  }
}
it('does not re-add a group member after close while projection is behind',
  closedGroupCannotReadd, serviceTimeoutMs);

/** Let a participant leave or be removed even after the group closes. */
async function removeAfterGroupClose(action: typeof removeParticipant | typeof leaveGroup)
{
  const fixture = await directFixture();
  try {
    await fixture.create(ChatAccess.Group);
    assert.equal((await closeChat(fixture, 'group-close')).statusCode, 200);
    const memberId = action === leaveGroup ? ActorId.Bob : ActorId.Alice;
    const participants = await fixture.app.inject({
      url: '/api/conversations/direct/participants', headers: fixture.headers(memberId),
    });
    assert.equal(participants.statusCode, 200);
    const accessPosition = chatParticipantsSchema.parse(participants.json()).accessPosition;
    const payload = action === leaveGroup
      ? { id: `closed-${action}`, action, expectedAccessPosition: accessPosition }
      : { id: `closed-${action}`, action, participantId: ActorId.Bob,
        expectedAccessPosition: accessPosition };
    const removal = await fixture.app.inject({ method: 'POST',
      url: '/api/conversations/direct/participants', headers: fixture.headers(memberId),
      payload,
    });
    assert.equal(removal.statusCode, 200);
    const saved = await history(fixture.nats.store, 'participation-direct', 'test');
    assert.equal(saved.length, 1);
    assert.ok(saved[0]);
    const eventCheck = expect(saved[0].event);
    eventCheck.toMatchObject({ type: ChatEvent.ParticipantRemoved,
      data: { participantId: ActorId.Bob, removedBy: memberId } });
    const beforeProjection = await fixture.app.inject({
      url: '/api/conversations/direct/messages', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(beforeProjection.statusCode, 403);
    await fixture.auth.handler.handle(saved[0].event, fixture.db);
    await fixture.runner.run(conversations);
    const afterProjection = await fixture.app.inject({
      url: '/api/conversations/direct/messages', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(afterProjection.statusCode, 403);
  } finally {
    await fixture.close();
  }
}
it.each([removeParticipant, leaveGroup] as const)(
  'allows a group participant to %s after public close and revokes history access',
  removeAfterGroupClose, serviceTimeoutMs);

/** Refuse an invalid origin before checking the body. Reject malformed choices without a write. */
async function rejectInvalidChoice()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    const before = await fixture.nats.store.head();
    const payload = {
      id: 'invalid-choice',
      action: archiveChoice,
      archived: true,
      joinEventId: 'create',
      expectedArchivePosition: -1,
    };
    const request = {
      method: HttpMethod.Write,
      url: '/api/conversations/direct/state',
      headers: fixture.headers(),
      payload,
    };
    const headers = { ...request.headers, origin: 'https://other.example.test' };
    const foreign = { ...request, headers };
    const refused = await fixture.app.inject(foreign);
    assert.equal(refused.statusCode, 403);
    const invalid = await fixture.app.inject(request);
    assert.equal(invalid.statusCode, 400);
    const refusal = z.strictObject({ status: z.literal(Reply.Refused) });
    refusal.parse(refused.json());
    refusal.parse(invalid.json());
    assert.equal(invalid.headers['cache-control'], 'no-store');
    assert.equal(await fixture.nats.store.head(), before);
  } finally {
    await fixture.close();
  }
}

it('checks origin before preference fields and never saves a malformed choice',
  rejectInvalidChoice, serviceTimeoutMs);

/** Recover a saved archive change before the conversation list catches up. */
async function archiveAfterLostReply()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    const input: StateCommand = { id: archiveChoice, action: archiveChoice, archived: true,
      joinEventId: 'create', expectedArchivePosition: 0 };
    const append = fixture.nats.store.append.bind(fixture.nats.store);

    /** Keep the saved event but simulate a lost acknowledgement. */
    async function loseReply(command: Parameters<typeof append>[0])
    {
      await append(command);
      return { status: Reply.Unavailable, cause: new Error('Lost reply') };
    }
    const lost = vi.spyOn(fixture.nats.store, 'append');
    lost.mockImplementationOnce(loseReply);
    assert.equal((await saveState(fixture, input)).statusCode, 503);
    lost.mockRestore();
    const statusRequest = { url: '/api/conversations/direct/changes/archive',
      headers: fixture.headers() };
    const status = await fixture.app.inject(statusRequest);
    assert.equal(status.statusCode, 200);
    const parseCheck = expect(chatChangeSchema.parse(status.json()));
    parseCheck.toMatchObject({
      type: archiveEvent, projection: { content: 'applying', iam: 'current' },
    });
    const retry = await saveState(fixture, input);
    assert.equal(retry.statusCode, 200);
    assert.equal((await history(fixture.nats.store, 'chat-state-alice', 'test')).length, 1);
    const changedChoice = { ...input, archived: false };
    assert.equal((await saveState(fixture, changedChoice)).statusCode, 409);
    const changedExpectation = { ...input, expectedArchivePosition: 1 };
    assert.equal((await saveState(fixture, changedExpectation)).statusCode, 409);
    const stale = { ...input, id: 'stale', archived: false };
    assert.equal((await saveState(fixture, stale)).statusCode, 409);
    await fixture.runner.run(conversations);
    const secondDevice = buildServer(fixture.config, { chat: fixture.options });
    try {
      const recent = await secondDevice.inject({ url: '/api/conversations',
        headers: fixture.headers() });
      assert.equal(chatListSchema.parse(recent.json()).rows.length, 0);
      const archived = await secondDevice.inject({ url: '/api/conversations?section=archived',
        headers: fixture.headers() });
      const responseCheck = expect(chatListSchema.parse(archived.json()).rows[0]);
      responseCheck.toMatchObject({
        archived: true, joinEventId: 'create',
          archivePosition: appendReceiptSchema.parse(retry.json()).sequence,
      });
      const bob = await secondDevice.inject({ ...statusRequest, headers: fixture.headers(ActorId.Bob) });
      assert.equal(bob.statusCode, 404);
    } finally {
      await secondDevice.close();
    }
    const foreign = await saveState(fixture, input, memberCarol);
    assert.equal(foreign.statusCode, 403);
    const badOrigin = { ...fixture.headers(), origin: 'https://other.example.test' };
    const refused = await fixture.app.inject({ method: 'POST',
      url: '/api/conversations/direct/state', headers: badOrigin, payload: input });
    assert.equal(refused.statusCode, 403);
    assert.equal(refused.headers['cache-control'], 'no-store');
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.ok(rows[0]);
    assert.equal(rows.length, 1);
    assert.equal(await fixture.nats.store.head(), rows[0].sequence + 1);
  } finally {
    await fixture.close();
  }
}
it('saves archive once after a lost reply and verifies private status before projection',
  archiveAfterLostReply, serviceTimeoutMs);

/** Keep the newest valid read position across devices and replay. */
async function readMaximumAcrossDevices()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    const send = { method: HttpMethod.Write, url: '/api/conversations/direct/messages',
      headers: fixture.headers(ActorId.Bob), payload: { id: 'message', text: 'Visible message' } };
    const posted = await fixture.app.inject(send);
    await fixture.runner.run(conversations);
    const throughPosition = appendReceiptSchema.parse(posted.json()).sequence;
    const input: StateCommand = { id: readChoice, action: readChoice, joinEventId: 'create',
      throughPosition, throughEventId: 'message' };
    const wrongId = { ...input, throughEventId: 'wrong' };
    const wrongPosition = { ...input, throughPosition: 1 };
    assert.equal((await saveState(fixture, wrongId)).statusCode, 409);
    assert.equal((await saveState(fixture, wrongPosition)).statusCode, 409);
    const newer = await saveState(fixture, input);
    assert.equal(newer.statusCode, 200);
    assert.equal((await saveState(fixture, input)).body, newer.body);
    const changedRead = { ...input, throughEventId: 'create' };
    assert.equal((await saveState(fixture, changedRead)).statusCode, 409);
    const creationRows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.ok(creationRows[0]);
    const older = { ...input, id: 'older-device', throughPosition: creationRows[0].sequence,
      throughEventId: 'create' };
    assert.equal((await saveState(fixture, older)).statusCode, 200);
    await fixture.runner.run(conversations);
    await fixture.runner.rebuild(conversations);
    const list = await fixture.app.inject({ url: '/api/conversations', headers: fixture.headers() });
    const responseCheck = expect(chatListSchema.parse(list.json()).rows[0]);
    responseCheck.toMatchObject({
      throughPosition, throughEventId: 'message', archived: false,
    });
    const preferences = await history(fixture.nats.store, 'chat-state-alice', 'test');
    assert.equal(preferences.length, 2);
    const preference = preferences.at(-1);
    assert.ok(preference);
    assert.equal(await fixture.nats.store.head(), preference.sequence);
    assert.equal(await fixture.nats.store.head('computer-*'), 0);
    assert.equal(await fixture.nats.store.head('budget-*'), 0);
  } finally {
    await fixture.close();
  }
}
it('verifies read references and keeps the maximum across devices and rebuild',
  readMaximumAcrossDevices, serviceTimeoutMs);

/** Require a new join before accepting archive and read references again. */
async function choicesAfterReaddition()
{
  const fixture = await directFixture();
  try {
    await fixture.create(ChatAccess.Group);
    const archived: StateCommand = { id: 'archive-bob', action: archiveChoice, archived: true,
      joinEventId: 'create', expectedArchivePosition: 0 };
    assert.equal((await saveState(fixture, archived, ActorId.Bob)).statusCode, 200);
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.ok(rows[0]);
    const read: StateCommand = { id: 'read-bob', action: readChoice, joinEventId: 'create',
      throughPosition: rows[0].sequence, throughEventId: 'create' };
    assert.equal((await saveState(fixture, read, ActorId.Bob)).statusCode, 200);
    await fixture.append('participation-direct', ChatEvent.ParticipantRemoved, {
      conversationId: StartWire.Direct, participantId: ActorId.Bob, removedBy: ActorId.Alice,
    }, false);
    assert.equal((await saveState(fixture, archived, ActorId.Bob)).statusCode, 403);
    const status = { url: '/api/conversations/direct/changes/archive-bob',
      headers: fixture.headers(ActorId.Bob) };
    assert.equal((await fixture.app.inject(status)).statusCode, 403);
    const joined = await fixture.append('participation-direct', 'participant.added', {
      conversationId: StartWire.Direct, participantId: ActorId.Bob, addedBy: ActorId.Alice,
    });
    await fixture.runner.run(conversations);
    assert.equal((await saveState(fixture, archived, ActorId.Bob)).statusCode, 409);
    assert.equal((await saveState(fixture, read, ActorId.Bob)).statusCode, 409);
    assert.equal((await fixture.app.inject(status)).statusCode, 404);
    const list = await fixture.app.inject({ url: '/api/conversations',
      headers: fixture.headers(ActorId.Bob) });
    const responseCheck = expect(chatListSchema.parse(list.json()).rows[0]);
    responseCheck.toMatchObject({
      archived: false, archivePosition: 0, throughPosition: 0, joinEventId: joined.id,
    });
    const preJoin = { ...read, id: 'pre-join', joinEventId: joined.id };
    assert.equal((await saveState(fixture, preJoin, ActorId.Bob)).statusCode, 409);
    const fresh = { ...archived, id: 'fresh', joinEventId: joined.id };
    assert.equal((await saveState(fixture, fresh, ActorId.Bob)).statusCode, 200);
  } finally {
    await fixture.close();
  }
}
it('refuses removed readers and resets archive and read choices after re-addition',
  choicesAfterReaddition, serviceTimeoutMs);

/** Distinguish harmless retries from racing changes to the same choice. */
async function concurrentPreferenceRequests()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    const input: StateCommand = { id: 'same-id', action: archiveChoice, archived: true,
      joinEventId: 'create', expectedArchivePosition: 0 };
    const retries = [saveState(fixture, input), saveState(fixture, input)];
    const replies = await Promise.all(retries);
    assert.ok(replies[0]);
    assert.ok(replies[1]);
    assert.equal(replies[0].statusCode, 200);
    assert.equal(replies[1].body, replies[0].body);
    const archivePosition = appendReceiptSchema.parse(replies[0].json()).sequence;
    const changed = { ...input, id: 'raced-id', expectedArchivePosition: archivePosition };
    const opposite = { ...changed, archived: false };
    const races = [saveState(fixture, changed), saveState(fixture, opposite)];
    const outcomes = await Promise.all(races);

    /** Compare the HTTP results of simultaneous commands. */
    function statusCode(response: (typeof outcomes)[number])
    {
      return response.statusCode;
    }
    const codes = outcomes.map(statusCode);
    const sortCheck = expect(codes.sort());
    sortCheck.toEqual([200, 409]);
    const preferences = await history(fixture.nats.store, 'chat-state-alice', 'test');
    const latestChoice = preferences.at(-1);
    assert.ok(latestChoice);
    const latestPosition = latestChoice.sequence;
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.ok(rows[0]);
    const read: StateCommand = { id: 'intervening-read', action: readChoice, joinEventId: 'create',
      throughPosition: rows[0].sequence, throughEventId: 'create' };
    const append = fixture.nats.store.append.bind(fixture.nats.store);

    /** Move the read position while another device saves an archive choice. */
    async function anotherDeviceReads(command: Parameters<typeof append>[0])
    {
      assert.equal((await saveState(fixture, read)).statusCode, 200);
      return append(command);
    }
    const concurrent = vi.spyOn(fixture.nats.store, 'append');
    concurrent.mockImplementationOnce(anotherDeviceReads);
    const next = { ...input, id: 'after-read', expectedArchivePosition: latestPosition };
    assert.equal((await saveState(fixture, next)).statusCode, 200);
    concurrent.mockRestore();
    assert.equal((await saveState(fixture, input, ActorId.Bob)).statusCode, 200);
    const future = { ...read, id: 'future', throughPosition: 999999 };
    assert.equal((await saveState(fixture, future)).statusCode, 409);
  } finally {
    await fixture.close();
  }
}
it('checks concurrent payloads and retries unrelated preference changes within a bound',
  concurrentPreferenceRequests, serviceTimeoutMs);

/** Archive a closed assistant session without starting a new turn. */
async function archiveClosedPersonalSession()
{
  const fixture = await directFixture();
  try {
    const created = await fixture.append('conversation-direct', SharedEvent.ConversationCreated, {
      conversationId: StartWire.Direct, mode: SessionContext.Agent, createdBy: ActorId.Alice,
        assistantId: 'assistant',
    });
    await fixture.append('conversation-direct', ChatEvent.Closed, {
      conversationId: StartWire.Direct, closedBy: ActorId.Alice,
    }, false);
    await fixture.runner.run(conversations);
    const before = await fixture.nats.store.head();
    const input: StateCommand = { id: 'personal-archive', action: archiveChoice, archived: true,
      joinEventId: created.id, expectedArchivePosition: 0 };
    assert.equal((await saveState(fixture, input)).statusCode, 200);
    await fixture.runner.run(conversations);
    const list = await fixture.app.inject({ url: '/api/conversations?section=archived',
      headers: fixture.headers() });
    const parseCheck = expect(chatListSchema.parse(list.json()).rows[0]);
    parseCheck.toMatchObject({ archived: true,
      mode: SessionContext.Agent, status: closedChat });
    assert.equal(await fixture.nats.store.head(), before + 1);
    assert.equal(await fixture.nats.store.head('computer-*'), 0);
    assert.equal(await fixture.nats.store.head('budget-*'), 0);
  } finally {
    await fixture.close();
  }
}
it('archives closed personal sessions without spending access or computer activity',
  archiveClosedPersonalSession, serviceTimeoutMs);
