/** @file Check access, message replay and admission across Server, OpenFGA and the event log. */
import assertStrict from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { assert, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { natsFixture } from '@opencrane/event-store/testing';
import type { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { principalSchema } from '@opencrane/events-envelope';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { TurnExecutionMode, TurnStatus } from '@opencrane/events-conversations-turns/fields';
import { BudgetScope } from '@opencrane/events-fields/budget';
import { MemberRole, type memberRemovedDataSchema } from '@opencrane/events-people-membership';
import type { MemberJoinedData } from '@opencrane/events-people-membership/types';

import { recordReport, recordReports, reportPosition } from '../../../src/chat/reports/reports.ts';

const memberJoined = 'member.joined';
const memberRemoved = 'member.removed';
const computerReady = 'computer.ready';
const computerTurnStarted = 'computer.turn_started';
const assistantSessionOnWire = 'agent_session';

async function reservesProviderConversationPrefix()
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/chat-provider-prefix-`);
  try {
    const context = { silo: 'test', memberId: 'alice' };
    const input = { id: 'create-reserved', conversationId: 'provider-primary',
      assistantId: 'assistant' };

    const chatResultCheck = expect(chatCommand(nats.store, context, input));
    await chatResultCheck.rejects.toThrow();
    assertStrict.equal(await nats.store.head('conversation-provider-primary'), 0);
  } finally {
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}
it('reserves the provider conversation prefix for verification accounting',
  reservesProviderConversationPrefix);

async function rejectConflictingPostRetries()
{
  const nats = await natsFixture(), directory = await mkdtemp(`${tmpdir()}/chat-keys-`);
  try {
    const conversationId = randomUUID();
    const context = { silo: 'test', memberId: 'alice' };

    const created = { id: randomUUID(), conversationId, assistantId: 'assistant' };
    assert.strictEqual((await chatCommand(nats.store, context, created)).status, 'appended');
    assert.strictEqual((await chatCommand(nats.store, context, created)).status, 'appended');
    const raw = await nats.connection.request('$JS.API.STREAM.MSG.GET.EVENTS', JSON.stringify({ seq: 1 }));
    const stored = raw.json<{ message: { data: string } }>();
    const encoded = Buffer.from(stored.message.data, 'base64');
    const savedData = z.object({ data: z.object({ mode: z.string() }) });
    const decoded = savedData.parse(JSON.parse(encoded.toString()));
    const savedEnvelopeCheck = expect(decoded);
    savedEnvelopeCheck.toMatchObject({ data: { mode: assistantSessionOnWire } });
    const posted = { id: randomUUID(), conversationId, text: 'Hello computer' };
    assert.strictEqual((await chatCommand(nats.store, context, posted)).status, 'appended');
    assert.strictEqual((await chatCommand(nats.store, context, posted)).status, 'appended');
    const changedMessageCheck = expect(chatCommand(nats.store, context, { ...posted, text: 'different' }));
    await changedMessageCheck.rejects.toThrow('Id reused');
    const events = await chatHistory(nats.store, context.silo, conversationId);
    function savedType(row: (typeof events)[number])
    {
      return row.event.type;
    }
    const createdRecordsCheck = expect(events.map(savedType));
    createdRecordsCheck.toEqual(['conversation.created', 'message.posted']);
    const savedMessageCheck = expect(events[1]!.event.data);
    savedMessageCheck.toMatchObject({ utterance: 'Hello computer' });
    const readableMessageCheck = expect(events[1]!.event.data);
    readableMessageCheck.not.toHaveProperty('ciphertext');
    assert.strictEqual(conversationUtteranceSchema.parse(events[1]!.event.data), 'Hello computer');
  } finally { await nats.close(); await rm(directory, { recursive: true, force: true }); }
}

it('creates and posts with event-id retries, rejects changed retries, and stores readable conversation prose',
  rejectConflictingPostRetries);

async function rebuildChatFromEvents()
{
  const { databases } = await import('@opencrane/authz/testing');
  const { pgDb } = await import('@opencrane/projections/postgres');
  const { ProjectionRunner } = await import('@opencrane/projections/runner');
  const { conversations, readConversation } = await import('@opencrane/projections/conversations');
  const { createLogger } = await import('@opencrane/observability');
  const nats = await natsFixture(), dbs = await databases(), directory = await mkdtemp(`${tmpdir()}/chat-keys-`);
  try {
    const conversationId = randomUUID();
    await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: randomUUID(), conversationId, assistantId: 'assistant' });
    await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: randomUUID(), conversationId, text: 'Hello computer' });
    const db = pgDb(dbs.queue), runner = new ProjectionRunner(db, nats.store, createLogger('chat-test', { level: 'silent' }));
    await runner.initialise(conversations); await runner.run(conversations);
    const posted = (await chatHistory(nats.store, 'test', conversationId))[1]!.event;
    const context = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };
    const report = { sequence: 1, conversationId, turnId: posted.id, assistantId: 'assistant', type: ComputerReportType.TurnStarted };
    const conflictingReportCheck = expect(recordReport(nats.store, context, { ...report, sequence: 2 }));
    await conflictingReportCheck.rejects.toThrow('sequence gap');
    await recordReport(nats.store, context, report);
    await recordReport(nats.store, context, report); // Lost acknowledgement, repeated on a new server connection.
    await recordReport(nats.store, context, { ...report, sequence: 2, type: ComputerReportType.MessageDelta, messageId: 'reply', text: 'Hello back' });
    await recordReport(nats.store, context, { ...report, sequence: 3, type: ComputerReportType.MessageCompleted, messageId: 'reply', text: 'Hello back' });
    await recordReport(nats.store, context, { ...report, sequence: 4, type: ComputerReportType.TurnCompleted });
    await runner.run(conversations);
    const before = await readConversation(db, 'test', conversationId);
    const createdSessionCheck = expect(before.rows[0]?.data);
    createdSessionCheck.toMatchObject({ mode: assistantSessionOnWire });
    function replayedType(row: (typeof before.rows)[number])
    {
      return row.type;
    }
    const replayedEventsCheck = expect(before.rows.map(replayedType));
    replayedEventsCheck.toEqual(['conversation.created', 'message.posted', 'agent.turn_started', 'agent.message_delta', 'agent.message_completed', 'agent.turn_completed']);
    assert.strictEqual(conversationUtteranceSchema.parse(before.rows[1]!.data), 'Hello computer');
    await runner.rebuild(conversations);
    const restoredConversationCheck = expect((await readConversation(db, 'test', conversationId)).rows);
    restoredConversationCheck.toEqual(before.rows);
  } finally { await nats.close(); await dbs.close(); await rm(directory, { recursive: true, force: true }); }
}

it('rebuilds conversation messages and report positions from NATS in real PostgreSQL',
  rebuildChatFromEvents, 30_000);

type AccessChange =
  | [typeof memberJoined, MemberJoinedData]
  | [typeof memberRemoved, z.infer<typeof memberRemovedDataSchema>]
  | [typeof ConversationEventType.Created, z.infer<typeof conversationCreatedDataSchema>];

/** Give every role a membership, then grant conversation access only to its creator. */
async function checkParticipantAccess()
{
  const { openfga } = await import('@opencrane/authz/testing');
  const { createStore } = await import('@opencrane/authz/client');
  const { memberAuthorisation } = await import('@opencrane/authz/members');
  const fga = await openfga();
  try {
    const binding = await createStore(fga.apiUrl, 'test');
    const auth = memberAuthorisation(binding);

    function query()
    {
      return Promise.resolve({ rows: [] });
    }

    async function apply(subject: string, ...[type, data]: AccessChange)
    {
      const event = {
        id: randomUUID(), type, subject, silo: 'test', time: new Date().toISOString(),
        source: 'test', correlation: {}, data,
      };
      await auth.handler.handle(event, { query });
    }

    const { Member, Owner, Admin } = MemberRole;
    for (const role of [Member, Owner, Admin]) {
      const member = { memberId: role, email: `${role}@example.test`, displayName: role, role };
      await apply(`member-${role}`, memberJoined, member);
    }

    const conversation = {
      conversationId: 'chat', assistantId: 'assistant',
      createdBy: Member, mode: ConversationMode.Assistant,
    };
    await apply('conversation-chat', ConversationEventType.Created, conversation);
    const participantRead = await auth.conversation(Member, 'chat', 'read');
    const participantPost = await auth.conversation(Member, 'chat', 'post');
    const adminRead = await auth.conversation(Admin, 'chat', 'read');
    const ownerPost = await auth.conversation(Owner, 'chat', 'post');
    assert.isTrue(participantRead.allowed);
    assert.isTrue(participantPost.allowed);
    assert.isFalse(adminRead.allowed);
    assert.isFalse(ownerPost.allowed);
    await apply(`member-${Member}`, memberRemoved, { memberId: Member, removedBy: Owner });
    const revokedRead = await auth.conversation(Member, 'chat', 'read');
    assert.isFalse(revokedRead.allowed);
  } finally {
    await fga.close();
  }
}

it('projects conversation access for participants only, including owners/admins, and revokes removed members',
  checkParticipantAccess, 120_000);

async function acknowledgeCommittedReport()
{
  const nats = await natsFixture(), directory = await mkdtemp(`${tmpdir()}/report-race-`);
  try {
    await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: 'create', conversationId: 'race', assistantId: 'assistant' });
    await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: 'message', conversationId: 'race', text: 'Hello' });
    const context = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };
    const report = { sequence: 1, conversationId: 'race', turnId: 'message', assistantId: 'assistant', type: ComputerReportType.MessageCompleted, messageId: 'reply' };
    // Hold both writers at the append boundary, after both have read the same history.
    let arrived = 0;
    const gate = Promise.withResolvers<void>();
    const store = nats.store;
    const append = store.append.bind(store);
    async function appendTogether(...args: Parameters<typeof append>)
    {
      arrived++;
      if (arrived === 2)
        gate.resolve();
      await gate.promise;
      return append(...args);
    }
    const appendSpy = vi.spyOn(store, 'append');
    appendSpy.mockImplementation(appendTogether);
    function writeReply(text: string)
    {
      return recordReport(store, context, { ...report, text });
    }
    const replies = ['first', 'second'].map(writeReply);
    const results = await Promise.allSettled(replies);
    function succeeded(result: (typeof results)[number])
    {
      const fulfilled = 'fulfilled';
      return result.status === fulfilled;
    }
    assert.lengthOf(results.filter(succeeded), 1);
    const winner = results.findIndex(succeeded);
    const rows = await chatHistory(nats.store, 'test', 'race');
    assert.strictEqual(conversationUtteranceSchema.parse(rows.at(-1)!.event.data), ['first', 'second'][winner]);
    const rejectedReportCheck = expect(recordReport(nats.store, context, { ...report, text: ['second', 'first'][winner] }));
    await rejectedReportCheck.rejects.toThrow('Report sequence reused');
  } finally { await nats.close(); await rm(directory, { recursive: true, force: true }); }
}

it('rejects a concurrent conflicting report and only acknowledges the committed payload in real NATS',
  acknowledgeCommittedReport);

async function checkImmutableSession()
{
  const nats = await natsFixture(), directory = await mkdtemp(`${tmpdir()}/chat-mode-`);
  try {
    const context = { silo: 'test', memberId: 'alice' };
    const input = { id: 'create-mode', conversationId: 'mode', assistantId: 'assistant' };
    await chatCommand(nats.store, context, input);
    const events = await chatHistory(nats.store, 'test', 'mode');
    const saved = expect(events[0]?.event.data);
    saved.toMatchObject({ mode: assistantSessionOnWire });
    for (const mode of [ConversationMode.Colleague, ConversationMode.Group]) {
      const humanChat = expect(chatCommand(nats.store, context, { ...input, mode }));
      await humanChat.rejects.toThrow();
    }
    assert.strictEqual(await nats.store.head(), 1);
  } finally { await nats.close(); await rm(directory, { recursive: true, force: true }); }
}

it('records immutable agent_session mode and refuses binding an assistant to a human mode',
  checkImmutableSession);

async function closeBeforeAdmission()
{
  const { turnCommand } = await import('@opencrane/computers-lifecycle/turns');
  const nats = await natsFixture(), directory = await mkdtemp(`${tmpdir()}/turn-close-`);
  try {
    const person = { silo: 'test', memberId: 'alice' };
    const create = { id: 'created', conversationId: 'early', assistantId: 'assistant' };
    await chatCommand(nats.store, person, create);
    const message = { id: 'message', conversationId: 'early', text: 'Hello' };
    await chatCommand(nats.store, person, message);
    const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
    const ready = {
      id: 'ready', commandId: 'ready', type: computerReady, subject: 'computer-assistant',
      silo: 'test', source: 'test', principal: { kind: principalSchema.shape.kind.enum.system, id: 'test' },
      time: new Date().toISOString(),
      data: { assistantId: 'assistant', computerId: 'computer', generation: 1 },
    };
    await nats.store.append({ expectedSequence: 0, event: ready });
    const turn = { conversationId: 'early', turnId: 'message' };
    await turnCommand(nats.store, context, { ...turn, status: TurnStatus.Completed });
    const lateStart = { ...turn, threadId: 'forged', status: TurnStatus.Started };
    const admission = expect(turnCommand(nats.store, context, lateStart));
    await admission.rejects.toThrow('Turn is closed');
  } finally { await nats.close(); await rm(directory, { recursive: true, force: true }); }
}

it('closes a turn permanently even if its terminal report arrives before server admission',
  closeBeforeAdmission);

async function bindPayingGroup()
{
  const { turnCommand } = await import('@opencrane/computers-lifecycle/turns');
  const { BudgetActor } = await import('@opencrane/models/budget-actor');
  const { envelope } = await import('@opencrane/event-store/model-event');
  const { history } = await import('@opencrane/event-store/event-history');
  const { createStore } = await import('@opencrane/authz/client');
  const { memberAuthorisation } = await import('@opencrane/authz/members');
  const { openfga, databases } = await import('@opencrane/authz/testing');
  const { pgDb } = await import('@opencrane/projections/postgres');
  const { readEvents } = await import('@opencrane/projections/runner');
  const nats = await natsFixture(), directory = await mkdtemp(`${tmpdir()}/turn-budget-`);
  const fga = await openfga();
  const dbs = await databases();
  const iam = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(iam);
  const person = { silo: 'test', memberId: 'alice' };

  async function setUpAssistants()
  {
    const joined = {
      memberId: 'alice', email: 'alice@example.test', displayName: 'Alice', role: MemberRole.Member,
    };
    const joinedMember = envelope('test', 'member-alice', memberJoined, joined);
    await nats.store.append({ expectedSequence: 0, event: joinedMember });
    const sales = { teamId: 'sales', name: 'Sales', createdBy: 'alice' };
    const createdTeam = envelope('test', 'team-sales', 'team.created', sales);
    await nats.store.append({ expectedSequence: 0, event: createdTeam });
    const teamHistory = await history(nats.store, 'team-sales', 'test');
    const teamHead = teamHistory.at(-1)!.sequence;
    const membership = { teamId: 'sales', memberId: 'alice', addedBy: 'alice' };
    const added = envelope('test', 'team-sales', 'team.member_added', membership);
    await nats.store.append({ expectedSequence: teamHead, event: added });

    for (const kind of [AssistantKind.Personal, AssistantKind.Team]) {
      const subject = `assistant-${kind}`;
      const owner = kind === AssistantKind.Team
        ? { ownerId: 'sales', payingGroupId: 'sales' }
        : { ownerId: 'alice' };
      const assistant = { assistantId: kind, ...owner, kind };
      const created = envelope('test', subject, 'assistant.created', assistant);
      await nats.store.append({ expectedSequence: 0, event: created });
      const machine = { assistantId: kind, computerId: kind, generation: 1 };
      const ready = envelope('test', `computer-${kind}`, computerReady, machine);
      await nats.store.append({ expectedSequence: 0, event: ready });

      const create = { id: `create-${kind}`, conversationId: kind, assistantId: kind };
      await chatCommand(nats.store, person, create);
      const message = { id: `message-${kind}`, conversationId: kind, text: 'Hello' };
      await chatCommand(nats.store, person, message);
    }
    const position = await nats.store.head();
    for await (const row of readEvents(nats.store, 1, position)) {
      if (auth.handler.eventTypes.includes(row.event.type)) {
        await auth.handler.handle(row.event, pgDb(dbs.queue));
      }
    }
  }

  try {
    const actor = new BudgetActor(nats.store, 'test');
    await actor.start(2000, 20000, 'personal-default');
    await setUpAssistants();
    const teamContext = { silo: 'test', assistantId: 'team', computerId: 'team', binding: iam };
    const context = { silo: 'test', assistantId: 'personal', computerId: 'personal' };
    const input = {
      conversationId: 'personal', turnId: 'message-personal', threadId: 'thread',
      status: TurnStatus.Started,
    };
    const first = expect(await turnCommand(nats.store, context, input));
    first.toMatchObject({ payingGroupId: 'personal-default' });
    await actor.configure({
      scope: BudgetScope.Organisation, ceilingCents: 20000,
      defaultPayingGroupId: 'new-default', setBy: 'alice',
    });
    const retried = expect(await turnCommand(nats.store, context, input));
    retried.toMatchObject({ payingGroupId: 'personal-default' });
    const saved = await history(nats.store, 'computer-personal', 'test');
    function isTurnStart(row: (typeof saved)[number])
    {
      return row.event.type === computerTurnStarted;
    }
    const starts = saved.filter(isTurnStart);
    assert.lengthOf(starts, 1);
    const teamTurn = {
      conversationId: 'team', turnId: 'message-team', threadId: 'team-thread',
      status: TurnStatus.Started, executionMode: TurnExecutionMode.Restricted,
    };
    const refused = expect(turnCommand(nats.store, teamContext, teamTurn));
    await refused.rejects.toThrow('Paying group unavailable');

    const create = {
      id: 'create-selected', conversationId: 'team-selected', assistantId: 'team',
      payingGroupId: 'sales',
    };
    await chatCommand(nats.store, person, create);
    const message = { id: 'message-selected', conversationId: 'team-selected', text: 'Hello' };
    await chatCommand(nats.store, person, message);
    const selected = await history(nats.store, 'conversation-team-selected', 'test');
    await auth.handler.handle(selected[0]!.event, pgDb(dbs.queue));
    const teamRequest = {
      ...teamTurn, conversationId: 'team-selected', turnId: 'message-selected',
      threadId: 'selected-thread',
    };
    const admitted = expect(await turnCommand(nats.store, teamContext, teamRequest));
    admitted.toMatchObject({ payingGroupId: 'sales' });
    const changedGroup = { ...create, payingGroupId: 'different' };
    const reuse = expect(chatCommand(nats.store, person, changedGroup));
    await reuse.rejects.toThrow('Id reused');
  } finally {
    await fga.close();
    await dbs.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('binds personal paying group at admission, keeps it on retries and refuses shared work without a group',
  bindPayingGroup);

const batchRaces = [
  { split: false, changed: true },
  { split: true, changed: true },
  { split: true, changed: false },
];
async function checksConcurrentBatchOriginals(test: typeof batchRaces[number])
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/batch-race-`);
  const release = Promise.withResolvers<void>();
  let pending: Promise<string> | undefined;
  try {


    const member = { silo: 'test', memberId: 'alice' };
    const created = { id: 'create', conversationId: 'race', assistantId: 'assistant' };
    const message = { id: 'message', conversationId: 'race', text: 'Hello' };
    await chatCommand(nats.store, member, created);
    await chatCommand(nats.store, member, message);
    const context = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };
    const originals = [batchReport(1, 'first '), batchReport(2, 'middle '),
      batchReport(3, 'last')];
    const submitted = [...originals];
    if (test.changed)
      submitted[0] = batchReport(1, 'never saved ');
    const entered = Promise.withResolvers<void>();
    const append = nats.store.append.bind(nats.store);
    let held = false;
    async function holdFirstAppend(command: Parameters<typeof append>[0])
    {
      if (!held) {
        held = true;
        entered.resolve();
        await release.promise;
      }
      return append(command);
    }
    const spy = vi.spyOn(nats.store, 'append');
    spy.mockImplementation(holdFirstAppend);
    pending = recordReports(nats.store, context, submitted);
    await entered.promise;
    if (test.split) {
      await recordReports(nats.store, context, originals.slice(0, 1));
      await recordReports(nats.store, context, originals.slice(1));
    } else {
      await recordReports(nats.store, context, originals);
    }
    release.resolve();
    const pendingCheck = expect(pending);
    if (test.changed) {
      await pendingCheck.rejects.toThrow('Report sequence reused');
    } else {
      await pendingCheck.resolves.toBe('recorded');
    }
    const rows = await chatHistory(nats.store, 'test', 'race');
    let text = '';
    for (const row of rows) {
      if (row.event.type === ComputerReportType.MessageDelta) {
        text += conversationUtteranceSchema.parse(row.event.data);
      }
    }
    assertStrict.equal(text, 'first middle last');
    assertStrict.equal(await reportPosition(nats.store, 'test', 'computer'), 3);
  } finally {
    release.resolve();
    await Promise.allSettled(pending ? [pending] : []);
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}
function batchReport(sequence: number, text: string)
{
  return { sequence, previousSequence: sequence - 1, conversationId: 'race',
    turnId: 'message', assistantId: 'assistant', type: ComputerReportType.MessageDelta,
    messageId: 'reply', text };
}
const batchChecks = it.each(batchRaces);
batchChecks(
  'checks every concurrent batch original in real NATS (split $split, changed $changed)',
  checksConcurrentBatchOriginals);
