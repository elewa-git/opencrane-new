/** @file Check who may change, leave or read a conversation before its tables catch up. */

import assert from 'node:assert/strict';
import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';

import { until } from '@opencrane/authz/testing';
import { type AppendCommand, type AppendResult, type StoredEvent } from '@opencrane/event-store/contract';
import { members } from '@opencrane/projections/members';
import { conversations } from '@opencrane/projections/conversations';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { chatParticipantsSchema } from '@opencrane/protocol-chat-participants';
import { ownConversation, fileCommand } from '@opencrane/files-submission/commands';
import { viewAccess, ViewAccessRefused } from '@opencrane/computers-viewing/access';
import { requireLegacyClosesProjected } from '@opencrane/conversations/participation';
import * as chatAccess from '@opencrane/conversations/access';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import { chatParticipantCommandSchema } from '@opencrane/protocol-chat-participants';

import { socketClose } from '../../../support/sockets/socket-close.ts';
import {
  ActorId, AccessRole, HttpMethod, SharedEvent, WorkStatus, MessageField,
} from '../../examples.ts';
import {
  memberCarol, memberRemoved, addParticipant, removeParticipant, leaveGroup,
  serviceTimeoutMs, removalWindowMs,
} from '../../direct/examples.ts';
import { savedCommand } from '../../direct/examples.ts';
import {
  ChatEvent, ChatAccess,
} from '../../children/wire-examples.ts';
import {
  fileUploaded, agentConversation, conversationRefused, bobMembership, coldDesktop,
  messagesRoute, filesRoute,
} from '../../../support/conversations/access/examples.ts';
import { fixture } from '../../../support/conversations/access/installation.ts';
import {
  openChatSocket, pauseFirstHistoryRead, isRefused,
} from '../../../support/conversations/access/socket.ts';

type Fixture = Awaited<ReturnType<typeof fixture>>;

it.each([false, true])('refuses a participation removal before IAM applies (blocked: %s)',
  participationRemoval, serviceTimeoutMs);

/** Refuse a removed participant without waiting for OpenFGA to catch up. */
async function participationRemoval(blocked: boolean)
{
  const context = await fixture();
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  let pause: ReturnType<typeof pauseFirstHistoryRead> | undefined;
  try {
    await context.agentSession('agent');
    if (blocked) {
      client = await openChatSocket(context, 'agent');
      pause = pauseFirstHistoryRead(context);
      const encrypted = ({ utterance: 'Never deliver this' });
      await context.append(agentConversation, SharedEvent.MessagePosted, {
        conversationId: 'agent', authorId: ActorId.Alice, authorKind: MessageField.Human,
        contentType: MessageField.Text, ...encrypted,
      }, false);
      await context.runner.run(conversations);
      await pause.reached;
    }
    const started = performance.now();
    await context.append('participation-agent', ChatEvent.ParticipantRemoved, {
      conversationId: 'agent', participantId: ActorId.Alice, removedBy: ActorId.Bob,
    }, false);
    if (!client) {
      // Subscribe after the append while the old permission still allows this person.
      client = await openChatSocket(context, 'agent', false);
    }

    /** Detect when the removed member’s subscription is no longer available. */
    function closed()
    {
      return client?.socket.readyState === WebSocket.CLOSED;
    }
    await until(closed, 1900);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(client.closeCode(), 1008);
    assert.equal(client.received.some(isRefused), true);
    const stringifyCheck = expect(JSON.stringify(client.received));
    stringifyCheck.not.toContain('Never deliver this');
  } finally {
    pause?.release();
    await client?.close();
    await context.close();
  }
}

it('limits late joins and re-joins to their latest interval, including titles and people',
  lateParticipantHistory, serviceTimeoutMs);

/** Keep earlier messages and people outside the returning participant’s interval. */
async function lateParticipantHistory()
{
  const context = await fixture();
  try {

    const creation = await context.append('conversation-group', SharedEvent.ConversationCreated, {
      conversationId: ChatAccess.Group, mode: ChatAccess.Group, createdBy: ActorId.Alice,
      participantIds: [ActorId.Alice, 'hidden-person'],
    });

    /** Keep the old and new membership intervals distinguishable by their text. */
    async function message(text: string)
    {
      const encrypted = ({ utterance: text });
      await context.append('conversation-group', SharedEvent.MessagePosted, {
        conversationId: ChatAccess.Group, authorId: ActorId.Alice, authorKind: MessageField.Human,
        contentType: MessageField.Text, ...encrypted,
      }, false);
    }
    await message('Secret original title');
    await context.append('participation-group', ChatEvent.ParticipantRemoved, {
      conversationId: ChatAccess.Group, participantId: 'hidden-person', removedBy: ActorId.Alice,
    });
    await context.append('conversation-group', ChatEvent.ParticipantAdded, {
      conversationId: ChatAccess.Group, participantId: ActorId.Bob, addedBy: ActorId.Alice,
    });
    await message('Old interval');
    await context.append('participation-group', ChatEvent.ParticipantRemoved, {
      conversationId: ChatAccess.Group, participantId: ActorId.Bob, removedBy: ActorId.Alice,
    });
    const join = await context.append('participation-group', ChatEvent.ParticipantAdded, {
      conversationId: ChatAccess.Group, participantId: ActorId.Bob, addedBy: ActorId.Alice,
    }, false);
    await context.runner.run(conversations);
    const request = { url: '/api/conversations/group/messages', headers: context.headers(ActorId.Bob) };
    assert.equal((await context.app.inject(request)).statusCode, 425);
    await context.auth.handler.handle(join, context.db);
    await message('Visible first message');
    await context.append('participation-group', ChatEvent.ParticipantAdded, {
      conversationId: ChatAccess.Group, participantId: ActorId.Bob, addedBy: ActorId.Alice,
    }, false);
    await context.runner.run(conversations);
    const response = await context.app.inject(request);
    assert.equal(response.statusCode, 200, response.body);
    const bodyCheck = expect(response.body);
    bodyCheck.toContain('Visible first message');
    assert.doesNotMatch(response.body, /Secret original title|Old interval|hidden-person/);
    const oldStatus = { url: `/api/conversations/group/changes/${creation.id}`,
      headers: context.headers(ActorId.Bob) };
    assert.equal((await context.app.inject(oldStatus)).statusCode, 404);
    const list = await context.app.inject({ url: '/api/conversations',
      headers: context.headers(ActorId.Bob) });
    assert.equal(list.statusCode, 200, list.body);
    const bodyCheckAgain = expect(list.body);
    bodyCheckAgain.toContain('visible-first-message');
    assert.doesNotMatch(list.body, /Secret original title|hidden-person/);
    const posting = { method: HttpMethod.Write, url: '/api/conversations/group/messages',
      headers: context.headers(ActorId.Bob), payload: { id: 'group-post',
        text: 'Hello from the new interval' } };
    assert.equal((await context.app.inject(posting)).statusCode, 200);
  } finally {
    await context.close();
  }
}

it('refuses approvals, file commands and live view on an unapplied participant removal',
  removedParticipantReaders, serviceTimeoutMs);

/** Restrict even masked command text to people still in the chat. */
async function limitsCommandPreview()
{
  const context = await fixture();
  try {
    await context.agentSession('agent');
    const preview = 'rg ••• •••';
    const view = { preview };
    await context.append(agentConversation, SharedEvent.CommandRan, {
      conversationId: 'agent', turnId: 'agent-turn', commandDigest: 'a'.repeat(64),
      exitCode: 0, activityLabel: 'Searched files', view,
    }, false);
    await context.runner.run(conversations);
    const url = '/api/conversations/agent/messages';
    const member = await context.app.inject({ url, headers: context.headers(ActorId.Alice) });
    assert.equal(member.statusCode, 200, member.body);
    const bodyCheck = expect(member.body);
    bodyCheck.toContain(preview);
    await context.append(bobMembership, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Bob, previousRole: AccessRole.Member, newRole: ActorId.Owner,
        changedBy: ActorId.Owner,
    });
    const outsider = await context.app.inject({ url, headers: context.headers(ActorId.Bob) });
    assert.equal(outsider.statusCode, 403, outsider.body);
    const bodyCheckAgain = expect(outsider.body);
    bodyCheckAgain.not.toContain(preview);
    await context.append('participation-agent', ChatEvent.ParticipantRemoved, {
      conversationId: 'agent', participantId: ActorId.Alice, removedBy: ActorId.Bob,
    }, false);
    const removed = await context.app.inject({ url, headers: context.headers(ActorId.Alice) });
    assert.equal(removed.statusCode, 403, removed.body);
    assert.equal(removed.body.includes(preview), false);
  } finally {
    await context.close();
  }
}
it('shows masked command text only to a current conversation member', limitsCommandPreview,
  serviceTimeoutMs);

/** Revoke reviews, files and desktop access together with participation. */
async function removedParticipantReaders()
{
  const context = await fixture();
  try {
    await context.agentSession('agent');
    const delivery = { allowParticipant: true };
    const store = context.nats.store;
    const initialAccess = ownConversation(store, 'test', 'agent', ActorId.Alice, delivery);
    const chatOwner = expect(initialAccess);
    await chatOwner.resolves.toBeDefined();
    await context.append('computer-assistant', SharedEvent.ComputerClaimed, {
      assistantId: 'assistant', computerId: 'desktop', generation: 1, tokenId: 'token:test',
    }, false);
    await context.append('computer-assistant', SharedEvent.ComputerReady, {
      assistantId: 'assistant', computerId: 'desktop', generation: 1, podUid: 'fixture',
    }, false);
    const desktop = expect(viewAccess(context.options, ActorId.Alice, 'agent'));
    await desktop.resolves.toMatchObject({
      computerId: 'desktop',
    });
    await context.append('participation-agent', ChatEvent.ParticipantRemoved, {
      conversationId: 'agent', participantId: ActorId.Alice, removedBy: ActorId.Bob,
    }, false);
    const approvals = await context.app.inject({ url: '/api/conversations/agent/approvals',
      headers: context.headers() });
    assert.equal(approvals.statusCode, 403, approvals.body);
    const removedAccess = ownConversation(store, 'test', 'agent', ActorId.Alice, delivery);
    const chatOwnerAfterChange = expect(removedAccess);
    await chatOwnerAfterChange.rejects.toMatchObject({ kind: conversationRefused });
    const file = { conversationId: 'agent', fileId: 'not-saved', uploadedBy: ActorId.Alice,
      name: 'notes.txt', size: 5, sha256: 'a'.repeat(64), mime: 'text/plain',
      objectKey: 'test/agent/not-saved' };
    const before = await context.nats.store.head(agentConversation);
    const writing = fileCommand(context.nats.store, { silo: 'test', memberId: ActorId.Alice,
      eventId: 'file-command',
    type: fileUploaded, value: file });
    const saveFile = expect(writing);
    await saveFile.rejects.toMatchObject({ kind: conversationRefused });
    assert.equal(await context.nats.store.head(agentConversation), before);
    const desktopAfterChange = expect(viewAccess(context.options, ActorId.Alice, 'agent'));
    await desktopAfterChange.rejects.toThrow();
  } finally {
    await context.close();
  }
}

/** Keep saved files readable when closing a conversation ends a desktop lease. */
async function retainsFilesAfterCloseBeforeBufferedReport()
{
  const context = await fixture();
  try {
    await context.agentSession('agent');
    await context.append('computer-assistant', SharedEvent.ComputerClaimed, {
      assistantId: 'assistant', computerId: 'desktop', generation: 1, tokenId: 'token:test',
    }, false);
    await context.append('computer-assistant', SharedEvent.ComputerReady, {
      assistantId: 'assistant', computerId: 'desktop', generation: 1, podUid: 'fixture',
    }, false);
    await context.runner.run(conversations);
    await context.append('participation-agent', ChatEvent.Closed, {
      conversationId: 'agent', closedBy: ActorId.Alice,
    }, false);
    await context.append(agentConversation, SharedEvent.TurnCompleted, {
      conversationId: 'agent', turnId: 'agent-turn',
    }, false);
    const response = await context.app.inject({ url: '/api/conversations/agent/files',
      headers: context.headers() });
    const fileStatus = expect.soft(response.statusCode, response.body);
    fileStatus.toBe(200);
    const closedDesktop = expect(viewAccess(context.options, ActorId.Alice, 'agent'));
    await closedDesktop.rejects.toThrow();
  } finally {
    await context.close();
  }
}
it('keeps saved file reads and ends desktop leases after an unprojected close',
  retainsFilesAfterCloseBeforeBufferedReport, serviceTimeoutMs);

/** Check older access records once and reuse their result during activity. */
async function retainsVerifiedLegacyParticipation()
{
  const context = await fixture();
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    await context.agentSession('agent');
    const legacy = await context.append(agentConversation, ChatEvent.ParticipantAdded, {
      conversationId: 'agent', participantId: ActorId.Bob, addedBy: ActorId.Alice,
    });
    for (let index = 0; index < 20; index++) {
      await context.append('participation-agent', ChatEvent.ParticipantRemoved, {
        conversationId: 'agent', participantId: ActorId.Bob, removedBy: ActorId.Alice,
      }, false);
      await context.append('participation-agent', ChatEvent.ParticipantAdded, {
        conversationId: 'agent', participantId: ActorId.Bob, addedBy: ActorId.Alice,
      }, false);
    }
    await context.runner.run(conversations);
    const read = vi.spyOn(context.nats.store, 'readEvent');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await context.app.inject({ url: '/api/conversations/agent/messages',
          headers: context.headers() });
        assert.equal(response.statusCode, 200, response.body);
      }
      const readPermission = expect(read);
      readPermission.toHaveBeenCalledTimes(1);
      const saved = await context.nats.store.readEvent(read.mock.calls[0]![0]);
      assert.equal(saved.event.id, legacy.id);
      client = await openChatSocket(context, 'agent');
      const started = performance.now();
      await context.append('participation-agent', ChatEvent.ParticipantRemoved, {
        conversationId: 'agent', participantId: ActorId.Alice, removedBy: ActorId.Bob,
      }, false);
      const response = await context.app.inject({ url: '/api/conversations/agent/messages',
        headers: context.headers() });
      assert.equal(response.statusCode, 403, response.body);

      /** Detect when the removed member’s subscription is no longer available. */
      function closed()
      {
        return client?.socket.readyState === WebSocket.CLOSED;
      }
      await until(closed, 1900);
      assert.ok(performance.now() - started < removalWindowMs);
      assert.equal(client.closeCode(), 1008);
    } finally {
      read.mockRestore();
    }
  } finally {
    await client?.close();
    await context.close();
  }
}
it('checks legacy participation once and skips modern events during repeated churn reads',
  retainsVerifiedLegacyParticipation, serviceTimeoutMs);

/** Start a group whose creator can review and change the audience. */
async function createParticipantGroup(context: Fixture, participantIds: string[] = [ActorId.Alice,
  ActorId.Bob])
{

  await context.append('conversation-participants', SharedEvent.ConversationCreated, {
    conversationId: 'participants', mode: ChatAccess.Group, createdBy: ActorId.Alice, participantIds,
  });
  await context.runner.run(conversations);
}

/** Register a new person before inviting them into the group. */
async function joinParticipantMember(context: Fixture, memberId: string)
{
  const emailName = memberId.replaceAll(':', '-');
  await context.append(`member-${memberId}`, SharedEvent.MemberInvited, {
    memberId, invitationId: `invite-${memberId}`, email: `${emailName}@example.test`,
    role: AccessRole.Member, invitedBy: ActorId.Alice, invitedIdentity: { issuer: context.config.issuerUrl,
      sub: memberId },
  }, false);
  await context.append(`member-${memberId}`, SharedEvent.MemberJoined, {
    memberId, invitationId: `invite-${memberId}`, email: `${emailName}@example.test`,
    displayName: memberId, role: AccessRole.Member,
  });
  await context.runner.run(members);
}

type ParticipantCommand = z.input<typeof chatParticipantCommandSchema>;
type ParticipantInput = ParticipantCommand | {
  id: string;
  participantId: string;
  action: typeof addParticipant;
  expectedAccessPosition: undefined;
};

/** Read or change the group’s audience as the selected member. */
async function participantRequest(context: Fixture, payload?: ParticipantInput,
  memberId: string = ActorId.Alice)
{
  const request = { method: payload ? HttpMethod.Write : HttpMethod.Read,
    url: '/api/conversations/participants/participants', headers: context.headers(memberId),
    ...(payload ? { payload } : {}) };
  return context.app.inject(request);
}

/** Bind the next edit to the exact membership list that the creator reviewed. */
async function participantPosition(context: Fixture)
{
  const response = await participantRequest(context);
  assert.equal(response.statusCode, 200, response.body);
  const people = chatParticipantsSchema.parse(response.json());
  return people.accessPosition;
}

/** Exercise additions, removals and retries across both ways of closing a chat. */
async function managesGroupParticipants(legacyClose: boolean)
{
  const context = await fixture();
  try {
    await createParticipantGroup(context);
    await joinParticipantMember(context, 'ext:jane');
    const expectedAccessPosition = await participantPosition(context);
    const add = { id: 'add-jane', action: addParticipant, participantId: 'ext:jane',
      expectedAccessPosition } satisfies ParticipantCommand;
    const denied = await participantRequest(context, add, ActorId.Bob);
    assert.equal(denied.statusCode, 403);
    const creatorLeave: ParticipantCommand = { id: 'creator-leave', action: leaveGroup,
      expectedAccessPosition };
    assert.equal((await participantRequest(context, creatorLeave)).statusCode, 403);
    const invalidTarget: ParticipantCommand = { id: 'absent', action: addParticipant,
      participantId: 'foreign',
      expectedAccessPosition };
    assert.equal((await participantRequest(context, invalidTarget)).statusCode, 403);
    assert.equal(await context.nats.store.head('participation-participants'), 0);
    const invalid = { ...add, expectedAccessPosition: undefined };
    assert.equal((await participantRequest(context, invalid)).statusCode, 400);
    const oversized = { ...add, id: 'a'.repeat(5000) };
    assert.equal((await participantRequest(context, oversized)).statusCode, 413);
    const added = await participantRequest(context, add);
    assert.equal(added.statusCode, 200, added.body);
    const saved = savedCommand.parse(added.json());
    await context.runner.run(conversations);
    const statusRequest = { url: '/api/conversations/participants/changes/add-jane',
      headers: context.headers() };
    const applying = await context.app.inject(statusRequest);
    const jsonCheck = expect(chatChangeSchema.parse(applying.json()));
    jsonCheck.toMatchObject({ projection: { iam: 'applying' } });
    const row = await context.nats.store.readEvent(saved.sequence);
    assert.equal(row.event.subject, 'participation-participants');
    await context.auth.handler.handle(row.event, context.db);
    const current = await context.app.inject(statusRequest);
    const jsonCheckAgain = expect(chatChangeSchema.parse(current.json()));
    jsonCheckAgain.toMatchObject({ projection: { iam: 'current' } });
    const people = await participantRequest(context, undefined, 'ext:jane');
    const currentMembers = expect(chatParticipantsSchema.parse(people.json()));
    currentMembers.toMatchObject({ canManage: false, canLeave: true,
      joinPosition: saved.sequence, accessPosition: saved.sequence });
    const bodyCheck = expect(people.body);
    bodyCheck.toContain('ext:jane');
    const remove: ParticipantCommand = { id: 'remove-jane', action: removeParticipant,
      participantId: 'ext:jane',
      expectedAccessPosition: saved.sequence };
    await context.append('member-ext:jane', memberRemoved, {
      memberId: 'ext:jane', removedBy: ActorId.Alice,
    }, false);
    assert.equal((await participantRequest(context, remove)).statusCode, 200);
    const before = await context.nats.store.head('participation-participants');
    const retry = await participantRequest(context, add);
    const replayedChange = expect(savedCommand.parse(retry.json()));
    replayedChange.toMatchObject(saved);
    assert.equal(await context.nats.store.head('participation-participants'), before);
    const changed = { ...add, participantId: ActorId.Bob };
    assert.equal((await participantRequest(context, changed)).statusCode, 409);
    await joinParticipantMember(context, memberCarol);
    let closeSubject: string = 'participation-participants';
    if (legacyClose)
      closeSubject = 'conversation-participants';
    await context.append(closeSubject, ChatEvent.Closed, {
      conversationId: 'participants', closedBy: ActorId.Alice,
    }, false);
    if (legacyClose) {
      // Project older closes before starting new writers, as an upgrade requires.
      await context.runner.run(conversations);
      const legacyCloses = expect(requireLegacyClosesProjected(context.nats.store, context.db));
      await legacyCloses.resolves.toBeUndefined();
    }
    assert.equal((await participantRequest(context, add)).statusCode, 200);
    const closedAdd: ParticipantCommand = { id: 'closed-add', action: addParticipant,
      participantId: memberCarol,
      expectedAccessPosition: before };
    assert.equal((await participantRequest(context, closedAdd)).statusCode, 409);
    const closedSend = await context.app.inject({
      method: HttpMethod.Write, url: '/api/conversations/participants/messages',
      headers: context.headers(), payload: { id: 'closed-send', text: 'Too late' },
    });
    assert.equal(closedSend.statusCode, 409, closedSend.body);
    const newEdit: ParticipantCommand = { id: 'closed-edit', action: removeParticipant,
      participantId: ActorId.Bob,
      expectedAccessPosition: before };
    assert.equal((await participantRequest(context, newEdit)).statusCode, 200);
    assert.equal((await participantRequest(context, undefined, 'ext:jane')).statusCode, 403);
  } finally {
    await context.close();
  }
}
it.each([false, true])(
  'checks creator rights, saved retries, departed targets, closure and IAM receipts (legacy: %s)',
  managesGroupParticipants, serviceTimeoutMs);

/** Keep two edits waiting until they refer to the same access position. */
function pauseParticipantAppends(context: Fixture)
{
  const append = context.nats.store.append.bind(context.nats.store);
  const ready = Promise.withResolvers<void>();
  const commands: AppendCommand[] = [];
  const results: AppendResult[] = [];

  /** Submit both changes before either caller can observe the other’s result. */
  async function appendTogether(command: AppendCommand)
  {
    commands.push(command);
    if (commands.length === 2)
      ready.resolve();
    // Hold both requests after admission so only the real append decides which is saved.
    await ready.promise;
    const result = await append(command);
    results.push(result);
    return result;
  }
  context.nats.store.append = appendTogether;

  /** Restore the original read functions before closing the store. */
  function restore()
  {
    ready.resolve();
    context.nats.store.append = append;
  }
  return { commands, results, restore };
}

/** Allow only one writer to fill the last available place. */
async function serialisesParticipantEdits()
{
  const context = await fixture();
  let paused: ReturnType<typeof pauseParticipantAppends> | undefined;
  try {
    const participantIds: string[] = [ActorId.Alice, ActorId.Bob];
    for (let index = 0; index < 94; index++) {
      participantIds.push(`person-${index}`);
    }
    await createParticipantGroup(context, participantIds);
    await joinParticipantMember(context, memberCarol);
    await joinParticipantMember(context, 'dave');
    const expectedAccessPosition = await participantPosition(context);
    const subject = 'participation-participants';
    const expectedSequence = await context.nats.store.head(subject);
    assert.equal(expectedSequence, 0);
    const first: ParticipantCommand = { id: 'add-carol', action: addParticipant, participantId: memberCarol,
      expectedAccessPosition };
    const second: ParticipantCommand = { id: 'add-dave', action: addParticipant, participantId: 'dave',
      expectedAccessPosition };
    paused = pauseParticipantAppends(context);
    const writes = [participantRequest(context, first), participantRequest(context, second)];
    const responses = await Promise.all(writes);
    paused.restore();
    assert.equal(paused.commands.length, 2);
    const expectedEvent = { subject, type: ChatEvent.ParticipantAdded };
    for (const command of paused.commands) {
      assert.equal(command.expectedSequence, expectedSequence);
      const eventCheck = expect(command.event);
      eventCheck.toMatchObject(expectedEvent);
    }

    /** Compare concurrent attempts to change participation. */
    function appendStatus(result: AppendResult)
    {
      return result.status;
    }
    const appendStatuses = paused.results.map(appendStatus);
    appendStatuses.sort();
    const appendStatusesCheck = expect(appendStatuses);
    appendStatusesCheck.toEqual([WorkStatus.Appended, 'conflict']);

    /** Compare the HTTP results without relying on which writer finished first. */
    function statusCode(response: typeof responses[number])
    {
      return response.statusCode;
    }
    const codes = responses.map(statusCode);
    codes.sort();
    const codesCheck = expect(codes);
    codesCheck.toEqual([200, 409]);
    const rows: StoredEvent[] = [];
    for await (const row of context.nats.store.readStream(subject)) {
      rows.push(row);
    }
    assert.equal(rows.length, 1);
    const saved = rows[0]!;
    assert.equal(saved.event.type, ChatEvent.ParticipantAdded);
    let addedParticipantId: string = memberCarol;
    if (responses[1]!.statusCode === 200)
      addedParticipantId = 'dave';
    const savedAddition = { conversationId: 'participants', addedBy: ActorId.Alice,
      participantId: addedParticipantId };
    const dataCheck = expect(saved.event.data);
    dataCheck.toEqual(savedAddition);
    participantIds.push(addedParticipantId);
    participantIds.sort();
    const people = await participantRequest(context);
    const audience = chatParticipantsSchema.parse(people.json());

    /** Identify a participant independently of their display name. */
    function memberId(person: typeof audience.rows[number])
    {
      return person.memberId;
    }
    const savedParticipantIds = audience.rows.map(memberId);
    savedParticipantIds.sort();
    const savedParticipantIdsCheck = expect(savedParticipantIds);
    savedParticipantIdsCheck.toEqual(participantIds);
    assert.equal(savedParticipantIds.length, 97);
    const creatorActions = { canManage: true, canLeave: false };
    const audienceCheck = expect(audience);
    audienceCheck.toMatchObject(creatorActions);
    const staleEdit: ParticipantCommand = { id: 'stale-remove', action: removeParticipant,
      participantId: ActorId.Bob,
      expectedAccessPosition };
    const staleResponse = await participantRequest(context, staleEdit);
    assert.equal(staleResponse.statusCode, 409, staleResponse.body);
    assert.equal(await context.nats.store.head(subject), saved.sequence);
  } finally {
    paused?.restore();
    await context.close();
  }
}
it('races two additions for the 97th participant through the real conditional append',
  serialisesParticipantEdits, serviceTimeoutMs);

/** Refuse another addition once the group has reached its limit. */
async function capsGroupParticipants()
{
  const context = await fixture();
  try {
    const participantIds: string[] = [ActorId.Alice, ActorId.Bob];
    for (let index = 0; index < 95; index++) participantIds.push(`person-${index}`);
    await createParticipantGroup(context, participantIds);
    const expectedAccessPosition = await participantPosition(context);
    const add: ParticipantCommand = { id: 'too-many', action: addParticipant, participantId: memberCarol,
      expectedAccessPosition };
    assert.equal((await participantRequest(context, add)).statusCode, 409);
    assert.equal(await context.nats.store.head('participation-participants'), 0);
  } finally {
    await context.close();
  }
}
it('refuses a 98th current participant', capsGroupParticipants, serviceTimeoutMs);

/** Check all reading paths when a member chooses to leave the group. */
async function leavesGroupAndRevokesReaders(blocked: boolean)
{
  const context = await fixture();
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  let pause: ReturnType<typeof pauseFirstHistoryRead> | undefined;
  try {
    await createParticipantGroup(context);
    const expectedAccessPosition = await participantPosition(context);
    client = await openChatSocket(context, 'participants', true, ActorId.Bob);
    if (blocked) {
      pause = pauseFirstHistoryRead(context);
      const encrypted = ({ utterance: 'Never deliver this' });
      await context.append('conversation-participants', SharedEvent.MessagePosted, {
        conversationId: 'participants', authorId: ActorId.Alice, authorKind: MessageField.Human,
        contentType: MessageField.Text, ...encrypted,
      }, false);
      await context.runner.run(conversations);
      await pause.reached;
    }
    const leave: ParticipantCommand = { id: 'leave-alice', action: removeParticipant,
      participantId: ActorId.Alice,
      expectedAccessPosition };
    assert.equal((await participantRequest(context, leave, ActorId.Bob)).statusCode, 403);
    const ownLeave: ParticipantCommand = { id: 'leave-bob', action: leaveGroup, expectedAccessPosition };
    const started = performance.now();
    const closed = socketClose(client.socket);
    const left = await participantRequest(context, ownLeave, ActorId.Bob);

    /** Observe when a participant who has left can no longer read live replies. */
    function socketClosed()
    {
      return client?.socket.readyState === WebSocket.CLOSED;
    }
    await until(socketClosed, 1900);
    await closed;
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(client.closeCode(), 1008);
    assert.equal(left.statusCode, 200, left.body);
    assert.equal((await participantRequest(context, ownLeave, ActorId.Bob)).statusCode, 403);
    // Keep the group readable with one person. Removal does not change its mode.
    assert.equal((await participantRequest(context)).statusCode, 200);
    for (const path of [messagesRoute, filesRoute, 'approvals', 'changes/leave-bob', 'participants']) {
      const response = await context.app.inject({
        url: `/api/conversations/participants/${path}`, headers: context.headers(ActorId.Bob),
      });
      assert.equal(response.statusCode, 403, response.body);
    }
    const formerParticipantDesktop = expect(viewAccess(context.options, ActorId.Bob, 'participants'));
    await formerParticipantDesktop.rejects.toThrow();
    assert.equal(client.received.some(isRefused), true);
    const stringifyCheck = expect(JSON.stringify(client.received));
    stringifyCheck.not.toContain('Never deliver this');
  } finally {
    pause?.release();
    await client?.close();
    await context.close();
  }
}
it.each([false, true])('revokes every read path after self-leave (blocked socket: %s)',
  leavesGroupAndRevokesReaders, serviceTimeoutMs);

/** Load old closing records before checking whether the target still belongs. */
async function checksParticipantAdmissionAfterColdHistory()
{
  const context = await fixture();
  const query = context.db.query.bind(context.db);
  const head = context.nats.store.head.bind(context.nats.store);
  let delayed = false;
  let revokeTarget = false;
  let targetChecks = 0;
  type HistoryRow = Awaited<ReturnType<typeof query>>['rows'][number];

  /** Delay the first lookup of a closing event before admitting a participant. */
  async function slowColdCloseLookup<Row extends HistoryRow, Args extends Parameters<typeof query>>(
    ...args: Args
  )
  {
    const sql = args[0];
    if (sql.includes("type = 'conversation.closed'") && !delayed) {
      delayed = true;
      await delay(2200);
    }
    return query<Row>(sql, args[1]);
  }

  /** Remove the proposed participant while checking their membership. */
  async function removeTargetDuringAdmission(subject?: string, deadline?: number)
  {
    if (revokeTarget && subject === bobMembership) {
      targetChecks++;
      if (targetChecks === 1) {
        await context.append(bobMembership, memberRemoved, {
          memberId: ActorId.Bob, removedBy: ActorId.Alice,
        }, false);
      }
    }
    return head(subject, deadline);
  }
  try {
    await createParticipantGroup(context);
    const expectedAccessPosition = await participantPosition(context);
    const encrypted = ({ utterance: 'Saved history' });
    await context.append('conversation-participants', SharedEvent.MessagePosted, {
      conversationId: 'participants', authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted,
    }, false);
    context.db.query = slowColdCloseLookup;
    const remove: ParticipantCommand = { id: 'cold-remove', action: removeParticipant,
      participantId: ActorId.Bob,
      expectedAccessPosition };
    const removed = await participantRequest(context, remove);
    assert.equal(removed.statusCode, 200, removed.body);
    const before = await context.nats.store.head('participation-participants');
    const add: ParticipantCommand = { id: 'revoked-target', action: addParticipant,
      participantId: ActorId.Bob,
      expectedAccessPosition: before };
    context.nats.store.head = removeTargetDuringAdmission;
    revokeTarget = true;
    const response = await participantRequest(context, add);
    assert.equal(delayed, true);
    assert.equal(response.statusCode, 409, response.body);
    assert.equal(targetChecks, 1);
    assert.equal(await head('participation-participants'), before);
  } finally {
    context.db.query = query;
    context.nats.store.head = head;
    await context.close();
  }
}
it('loads cold close history before admission and refuses a target removed during addition',
  checksParticipantAdmissionAfterColdHistory, serviceTimeoutMs);

/** Revoke the writer before the final participation check for a message. */
async function refusesRemovedAuthorAtParticipationCheck()
{
  const context = await fixture();
  const accessChecks = vi.spyOn(chatAccess, 'writeChatAccess');
  try {
    await createParticipantGroup(context);
    const request = { memberId: ActorId.Bob, conversationId: 'participants',
      relation: 'post' as const };
    const activePayload = { id: 'active-send', text: 'Still taking part' };
    const activeSend = { method: HttpMethod.Write,
      url: '/api/conversations/participants/messages',
      headers: context.headers(ActorId.Bob), payload: activePayload };
    const activeResponse = await context.app.inject(activeSend);
    assert.equal(activeResponse.statusCode, 200, activeResponse.body);
    const checkedAccess = expect(accessChecks);
    checkedAccess.toHaveBeenCalledExactlyOnceWith(context.options, request);
    const checkedAccessAfterChange = expect(accessChecks.mock.results[0]!.value);
    await checkedAccessAfterChange.resolves.toHaveProperty('mode', ChatAccess.Group);
    const expectedAccessPosition = await participantPosition(context);
    const remove: ParticipantCommand = { id: 'remove-author', action: removeParticipant,
      participantId: ActorId.Bob,
      expectedAccessPosition };
    const removed = await participantRequest(context, remove);
    assert.equal(removed.statusCode, 200, removed.body);
    // Keep IAM unchanged to prove that the saved removal stops the author first.
    const permission = await context.auth.conversation(ActorId.Bob, 'participants', 'post');
    assert.equal(permission.allowed, true);
    const before = await context.nats.store.head('conversation-participants');
    const payload = { id: 'removed-send', text: 'Forbidden' };
    const send = { method: HttpMethod.Write, url: '/api/conversations/participants/messages',
      headers: context.headers(ActorId.Bob), payload };
    const response = await context.app.inject(send);
    assert.equal(response.statusCode, 403, response.body);
    const accessChecksCheck = expect(accessChecks);
    accessChecksCheck.toHaveBeenCalledWith(context.options, request);
    assert.equal(await context.nats.store.head('conversation-participants'), before);
  } finally {
    accessChecks.mockRestore();
    await context.close();
  }
}
it('refuses a removed group author at the participation check before appending',
  refusesRemovedAuthorAtParticipationCheck, serviceTimeoutMs);

/** Require current desktop permission before the chat table has caught up. */
async function desktopWithColdFactsAndDelayedProjection()
{
  const context = await fixture();
  const readStream = context.nats.store.readStream.bind(context.nats.store);
  try {
    const checkpoint = await context.nats.store.head();
    await context.agentSession('cold-desktop');
    await context.append('computer-assistant', SharedEvent.ComputerClaimed, {
      assistantId: 'assistant', computerId: 'desktop', generation: 1, tokenId: 'token:test',
    }, false);
    await context.append('computer-assistant', SharedEvent.ComputerReady, {
      assistantId: 'assistant', computerId: 'desktop', generation: 1, podUid: 'fixture',
    }, false);
    const events: EventEnvelope[] = [];
    const encrypted = ({ utterance: 'Long saved chat' });
    for (let index = 0; index < 1000; index++) {
      const data = { conversationId: 'cold-desktop', authorId: ActorId.Alice, authorKind: MessageField.Human,
        contentType: MessageField.Text, ...encrypted };
      const event = envelope('test', coldDesktop, SharedEvent.MessagePosted, data);
      events.push(event);
    }
    await context.nats.seed(events);
    await context.db.query("UPDATE projection_checkpoints SET sequence = $1" +
      " WHERE name = 'conversations'", [checkpoint]);

    /** Fail if checking desktop access scans activity beyond the creation event. */
    async function* creationOnly(subject: string, from?: number, deadline?: number)
    {
      for await (const row of readStream(subject, from, deadline)) {
        if (subject === coldDesktop &&
            row.event.type !== SharedEvent.ConversationCreated) {
          throw new Error('Desktop access must not scan conversation activity');
        }
        yield row;
      }
    }
    const reads = vi.spyOn(context.nats.store, 'readStream');
    reads.mockImplementation(creationOnly);
    for (let attempt = 0; attempt < 2; attempt++) {
      const currentDesktop = expect(viewAccess(context.options, ActorId.Alice, 'cold-desktop'));
      await currentDesktop.resolves.toMatchObject({ computerId: 'desktop' });
    }
    reads.mockRestore();
  } finally {
    vi.restoreAllMocks();
    await context.close();
  }
}
it('admits and renews a desktop with cold facts while projection lags a long chat creation',
  desktopWithColdFactsAndDelayedProjection, serviceTimeoutMs);

/** Wait for older conversation closures to become visible before serving requests. */
async function requiresLegacyClosesBeforeStartup()
{
  const context = await fixture();
  try {
    await context.agentSession('legacy-close');
    const closed = envelope('test', 'conversation-legacy-close', ChatEvent.Closed, {
      conversationId: 'legacy-close', closedBy: ActorId.Alice,
    });
    await context.nats.seed([closed]);
    const beforeProjection = expect(requireLegacyClosesProjected(context.nats.store, context.db));
    await beforeProjection.rejects.toThrow('Conversation worker must catch up before server startup');
    await context.runner.run(conversations);
    const afterProjection = expect(requireLegacyClosesProjected(context.nats.store, context.db));
    await afterProjection.resolves.toBeUndefined();
    const access = viewAccess(context.options, ActorId.Alice, 'legacy-close');
    const desktopAccess = expect(access);
    await desktopAccess.rejects.toThrow(ViewAccessRefused);
    const refusalDetail = expect(access);
    await refusalDetail.rejects.toMatchObject({ cause: { message: 'Conversation closed' } });
  } finally {
    await context.close();
  }
}
it('requires older closing events to be projected before the server starts',
  requiresLegacyClosesBeforeStartup, serviceTimeoutMs);
