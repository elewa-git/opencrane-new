/** @file Check which turns a Computer may accept, repeat or close. */

import assert from 'node:assert/strict';
import { afterEach, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import {
  event as fixtureEvent, countReads, expectNoWholeReads, natsFixture,
} from '@opencrane/event-store/testing';
import { requiredExecutionMode } from '@opencrane/conversations/admission';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';

import { personalMemoryKeysFixture } from '../support/memory/delivery/personal-memory-keys.ts';
import {
  AccessRole, ActorId, SharedEvent, WorkStatus, Execution, MessageField, AssistantKind,
  AccessCase, SessionContext,
} from '../conversations/examples.ts';

const missingPosition = 'missing';
const differentPosition = 'different';
const computerSuspended = 'computer.suspended';
const closedTurn = 'Turn is closed';
const privateReuse = 'Private thread reused';
const assistantStream = 'assistant-assistant';
const fulfilled = 'fulfilled';
const assistantId = 'assistant';
const personalGroup = 'personal';

/** Record a pause of the later binding without altering the provider already selected. */
const bindingPause = {
  Assistant: 'assistant',
  Paused: 'paused',
  ByAdministrator: 'Paused by an administrator',
} as const;
const publicDirectory = 'public';
const modeMismatch = 'disagreement';
const unchanged = 'none';
const appendConflict = 'Turn append conflict or unavailable';
const admissionRefused = 'Turn admission was refused';

let nats: Awaited<ReturnType<typeof natsFixture>>;
const context = { silo: 'test', assistantId, computerId: 'computer' };
const input = { conversationId: 'chat', turnId: 'message', threadId: 'thread',
  status: WorkStatus.Started };
const subject = 'computer-assistant';
const identity = { assistantId, computerId: 'computer' };
const turnData = { ...identity, conversationId: 'chat', turnId: 'message', threadId: 'thread',
  requesterId: ActorId.Alice, task: 'chat_turn' };

/** Release the event log and remove the spies for this turn. */
async function close()
{
  vi.restoreAllMocks();
  await nats?.close();
}
afterEach(close);

/** Build a saved event belonging to the test installation. */
function event(id: string, subject: string, type: string)
{
  const base = fixtureEvent(id, subject, type);
  const data: Record<string, EventPayload[string]> = { ...base.data };
  delete data['memberId'];
  return { ...base, data };
}

/** Save a Computer event with the assistant identity used in the request. */
function computerEvent(id: string, type: string, data: EventPayload)
{
  return { ...event(id, subject, type), data };
}

type ComputerKind = typeof AssistantKind.Personal | typeof AssistantKind.Team;

/** Give the member an assistant, a running Computer and a budget. */
async function setup(kind: ComputerKind = AssistantKind.Personal)
{
  nats = await natsFixture();
  await nats.seed([
    { ...fixtureEvent('joined', 'member-alice', SharedEvent.MemberJoined), data: {
      memberId: ActorId.Alice, invitationId: 'invite-alice', role: AccessRole.Member,
      email: 'alice@example.test', displayName: 'Alice',
    } },
    { ...event('created', 'conversation-chat', SharedEvent.ConversationCreated), data: {
      conversationId: 'chat', assistantId, createdBy: ActorId.Alice, mode: SessionContext.Agent,
    } },
    { ...event('message', 'conversation-chat', SharedEvent.MessagePosted), data: {
      ...event('message', 'conversation-chat', SharedEvent.MessagePosted).data,
      conversationId: 'chat', authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text,
    } },
    { ...event(assistantId, assistantStream, SharedEvent.AssistantCreated), data: {
      assistantId, ownerId: ActorId.Alice, kind,
    } },
    computerEvent('ready', SharedEvent.ComputerReady, { ...identity, generation: 1 }),
    { ...event('budget', 'budget-test', 'budget.ceiling_set'), data: {
      scope: AccessCase.Global, dailyCeilingCents: 2000, ceilingCents: 20000,
      setBy: ActorId.Alice, defaultPayingGroupId: personalGroup,
    } },
  ]);
}
async function warmTurnDoesNotRereadComputer()
{
  await setup();
  const rows: ReturnType<typeof computerEvent>[] = [];
  const previousTurns = 500;
  for (let index = 0; index < previousTurns; index++) {
    const data = { ...turnData, turnId: `old-${index}`, threadId: `old-thread-${index}` };
    rows.push(computerEvent(`start-${index}`, SharedEvent.ComputerStarted, data));
    rows.push(computerEvent(`close-${index}`, SharedEvent.ComputerClosed, {
      ...data, status: WorkStatus.Completed,
    }));
  }
  await nats.seed(rows);
  const first = await turnCommand(nats.store, context, input);
  const reads = countReads(nats.store);
  const append = vi.spyOn(nats.store, 'append');
  const turnReply = expect(await turnCommand(nats.store, context, { ...input, replay: true }));
  turnReply.toEqual(first);
  assert.equal(append.mock.calls.length, 0);
  await turnCommand(nats.store, context, { ...input, status: WorkStatus.Completed });
  await nats.seed([{ ...event('next', 'conversation-chat', SharedEvent.MessagePosted),
    data: { ...event('next', 'conversation-chat', SharedEvent.MessagePosted).data,
      conversationId: 'chat', authorId: ActorId.Alice, authorKind: MessageField.Human,
        contentType: MessageField.Text } }]);
  const nextTurn = expect(await turnCommand(nats.store, context, { ...input, turnId: 'next' }));
  nextTurn.toMatchObject({
    turnId: 'next', payingGroupId: personalGroup,
  });
  expectNoWholeReads(reads.calls);
  let computerRows = 0;
  for (const call of reads.calls) {
    if (call.subject === subject)
      computerRows += call.rows;
  }
  const warmReadLimit = 5;
  assert.ok(computerRows <= warmReadLimit);
}
it('starts, closes and replays warm turns without rereading 500 earlier turns',
  warmTurnDoesNotRereadComputer);

type TurnRequest = Parameters<typeof turnCommand>[2];

/** Reject an unexpected admission or a change in the reported refusal. */
async function expectRefusal(request: TurnRequest, reason?: string)
{
  const outcome = expect(turnCommand(nats.store, context, request));
  await outcome.rejects.toThrow(reason);
}

async function refusesWrongReadBack(position: typeof missingPosition | typeof differentPosition)
{
  await setup();
  const append = nats.store.append.bind(nats.store);

  /** Point the receipt at a missing or unrelated event after the append. */
  async function wrongPosition(command: AppendCommand)
  {
    const result = await append(command);
    if (result.status !== WorkStatus.Appended)
      return result;
    if (position === missingPosition)
      return { ...result, sequence: result.sequence + 1 };
    const saved = await readEventAt(nats.store, subject, result.sequence, Infinity);
    if (!saved)
      throw new Error('Missing fixture start');
    await nats.seed([{ ...saved.event, id: 'other-start', commandId: 'other-start' }]);
    return { ...result, sequence: await nats.store.head(subject) };
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(wrongPosition);
  await expectRefusal(input, 'Turn binding conflict');
}
it.each([missingPosition, differentPosition] as const)(
  'refuses a %s event at the turn append position with the existing error', refusesWrongReadBack);

interface Refusal {
  name: string;
  type: string;
  data: EventPayload;
  error: string;
  kind?: ComputerKind;
  mode?: typeof Execution.Restricted | typeof Execution.MemoryFree;
}
const refusalCases: Refusal[] = [
  { name: 'a refused admission', type: SharedEvent.ComputerClosed,
    data: { ...turnData, status: WorkStatus.Failed }, error: admissionRefused },
  { name: 'a closed turn', type: SharedEvent.ComputerClosed,
    data: { ...turnData, status: WorkStatus.Completed }, error: closedTurn },
  { name: 'a thread used by another requester', type: SharedEvent.ComputerStarted,
    data: { ...turnData, turnId: 'old', requesterId: ActorId.Bob },
    error: 'Thread belongs to another requester or conversation' },
  { name: 'a thread used by another conversation', type: SharedEvent.ComputerStarted,
    data: { ...turnData, turnId: 'old', conversationId: 'other-chat' },
    error: 'Thread belongs to another requester or conversation' },
  { name: 'a restricted turn on a used memory-free thread', type: SharedEvent.ComputerStarted,
    data: { ...turnData, turnId: 'old', executionMode: Execution.MemoryFree },
    kind: AssistantKind.Team, mode: Execution.Restricted, error: privateReuse },
  { name: 'a memory-free turn on a used restricted thread', type: SharedEvent.ComputerStarted,
    data: { ...turnData, turnId: 'old', executionMode: Execution.Restricted },
    error: privateReuse },
  { name: 'a suspended computer', type: computerSuspended, data: identity,
    error: 'Computer is not ready' },
  { name: 'a different ready computer', type: SharedEvent.ComputerReady,
    data: { ...identity, computerId: 'other', generation: 1 }, error: 'Computer is not ready' },
  { name: 'a changed thread for an open turn', type: SharedEvent.ComputerStarted,
    data: { ...turnData, threadId: 'original' }, error: 'Thread mismatch' },
];
async function keepsRefusal(test: Refusal)
{
  await setup(test.kind);
  await nats.seed([computerEvent('previous', test.type, test.data)]);
  const start = { ...input, executionMode: test.mode ?? Execution.MemoryFree };
  await expectRefusal(start, test.error);
  const append = vi.spyOn(nats.store, 'append');
  const replay = { ...start, replay: true };
  if (test.error === closedTurn) {
    assert.equal(await turnCommand(nats.store, context, replay), undefined);
  } else if (test.error === privateReuse) {
    await expectRefusal(replay, admissionRefused);
  } else {
    await expectRefusal(replay, test.error);
  }
  assert.equal(append.mock.calls.length, 0);
}
it.each(refusalCases)('keeps the refusal for $name', keepsRefusal);

async function keepsFirstCloseAndLateStart()
{
  await setup();
  await nats.seed([computerEvent('first-close', SharedEvent.ComputerClosed, {
    ...turnData, status: WorkStatus.Completed,
  })]);
  await nats.seed([computerEvent('later-close', SharedEvent.ComputerClosed, {
    ...turnData, status: WorkStatus.Failed,
  })]);
  await expectRefusal(input, closedTurn);
  await nats.seed([computerEvent('late-start', SharedEvent.ComputerStarted, turnData)]);
  await expectRefusal(input, closedTurn);
  assert.equal(await turnCommand(nats.store, context, { ...input, replay: true }), undefined);
}
it('uses the first close and remembers a start arriving after it', keepsFirstCloseAndLateStart);

async function keepsFirstBindingAndLatestMode()
{
  await setup();
  const first = { ...turnData, payingGroupId: 'original-payer', executionMode: Execution.MemoryFree };
  await nats.seed([computerEvent('first-start', SharedEvent.ComputerStarted, first)]);
  await nats.seed([computerEvent('second-start', SharedEvent.ComputerStarted, {
    ...first, payingGroupId: 'later-payer', executionMode: Execution.Restricted,
  })]);
  const admitted = await turnCommand(nats.store, context, input);
  const admittedCheck = expect(admitted);
  admittedCheck.toMatchObject({ payingGroupId: 'original-payer', executionMode: Execution.Restricted });
  const append = vi.spyOn(nats.store, 'append');
  const turnReply = expect(await turnCommand(nats.store, context, input));
  turnReply.toEqual(admitted);
  assert.equal(append.mock.calls.length, 0);
}
it('keeps the first start binding and the newest start execution mode', keepsFirstBindingAndLatestMode);

async function refusesWrongSilo()
{
  await setup();
  const wrong = { ...computerEvent('wrong-silo', SharedEvent.ComputerReady, {
    ...identity, generation: 1,
  }), silo: 'other' };
  await nats.seed([wrong]);
  await expectRefusal(input, 'Computer silo mismatch');
}
it('keeps the computer silo mismatch refusal', refusesWrongSilo);

async function refusesFinalReportBeforeAdmission()
{
  await setup();
  await nats.seed([{ ...event(WorkStatus.Completed, 'conversation-chat', SharedEvent.TurnCompleted),
    data: { conversationId: 'chat', turnId: 'message' } }]);
  await expectRefusal(input, closedTurn);
  assert.equal(await turnCommand(nats.store, context, { ...input, replay: true }), undefined);
}
it('refuses a new start after the final report and accepts its recovery replay',
  refusesFinalReportBeforeAdmission);

async function keepsPositionFromBeforeAdmission()
{
  await setup();
  const readStream = nats.store.readStream.bind(nats.store);
  let suspended = false;

  /** Suspend the Computer after the initial readiness check. */
  async function* suspendDuringAdmission(subject: string, from?: number, deadline?: number)
  {
    if (subject === assistantStream && !suspended) {
      suspended = true;
      await nats.seed([computerEvent('suspend-during-admission', computerSuspended, identity)]);
    }
    yield* readStream(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(suspendDuringAdmission);
  await expectRefusal(input, appendConflict);
  const starts: StoredEvent[] = [];
  for await (const row of readStream('computer-assistant')) {
    if (row.event.type === SharedEvent.ComputerStarted)
      starts.push(row);
  }
  assert.equal(starts.length, 0);
}
it('keeps the position read with the facts when suspension lands during admission',
  keepsPositionFromBeforeAdmission);

async function failedCloseWithLateStartRemainsClosed()
{
  await setup();
  await nats.seed([computerEvent('failed-close', SharedEvent.ComputerClosed, {
    ...turnData, status: WorkStatus.Failed,
  })]);
  await nats.seed([computerEvent('late-start', SharedEvent.ComputerStarted, turnData)]);
  await expectRefusal(input, closedTurn);
  assert.equal(await turnCommand(nats.store, context, { ...input, replay: true }), undefined);
}
it('keeps a failed closed turn closed when a start arrives later', failedCloseWithLateStartRemainsClosed);

async function keepsConcurrentTurnCondition()
{
  await setup();
  const next = event('next-message', 'conversation-chat', SharedEvent.MessagePosted);
  await nats.seed([{ ...next, data: { ...next.data, conversationId: 'chat', authorId: ActorId.Alice } }]);
  const append = nats.store.append.bind(nats.store);
  let arrivals = 0;
  const ready = Promise.withResolvers<void>();

  /** Hold the first writer until both callers are ready to append. */
  async function appendTogether(command: AppendCommand)
  {
    arrivals++;
    if (arrivals === 2)
      ready.resolve();
    await ready.promise;
    return append(command);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(appendTogether);
  const secondInput = { ...input, turnId: 'next-message', threadId: 'next-thread' };
  const outcomes = await Promise.allSettled([
    turnCommand(nats.store, context, input), turnCommand(nats.store, context, secondInput),
  ]);
  let started = 0;
  const refused: Error[] = [];
  for (const outcome of outcomes) {
    if (outcome.status === fulfilled) {
      started++;
      continue;
    }
    assert.ok(outcome.reason instanceof Error);
    refused.push(outcome.reason);
  }
  assert.equal(started, 1);
  assert.equal(refused.length, 1);
  assert.equal(refused[0]?.message, appendConflict);
}
it('keeps one conditional append when two new turns race on an assistant', keepsConcurrentTurnCondition);

async function keepsRecordedProviderChoice()
{
  await setup();
  const choice = { providerId: 'primary', bindingSequence: 12, model: 'gpt-6-luna' };
  const started = { ...turnData, payingGroupId: personalGroup, ...choice };
  await nats.seed([computerEvent('bound-start', SharedEvent.ComputerStarted, started)]);
  const admitted = await turnCommand(nats.store, context, input);
  const admittedCheck = expect(admitted);
  admittedCheck.toMatchObject(choice);
  const moved = { providerId: 'secondary', revision: 3, changedBy: ActorId.Alice,
    kind: bindingPause.Assistant, dependantId: assistantId, task: 'chat_turn',
    previousBindingSequence: 12, expectedProviderSequence: 12,
    state: bindingPause.Paused, model: 'gpt-6.1-sol', reason: bindingPause.ByAdministrator };
  await nats.seed([{ ...event('moved', 'provider-secondary', 'provider.model_binding_set'),
    data: moved }]);
  const turnReply = expect(await turnCommand(nats.store, context, { ...input, replay: true }));
  turnReply.toEqual(admitted);
  await turnCommand(nats.store, context, { ...input, status: WorkStatus.Completed });
  let lastData: EventPayload | undefined;
  for await (const row of nats.store.readStream(subject)) {
    lastData = row.event.data;
  }
  const lastDataCheck = expect(lastData);
  lastDataCheck.toMatchObject({ ...choice, status: WorkStatus.Completed });
}
it('keeps the recorded provider and model on replay and closure after a binding moves',
  keepsRecordedProviderChoice);

const removedTurnCases = [false, true];
async function refusesRemovedTurnRequester(repeat: boolean)
{
  await setup();
  if (repeat)
    await turnCommand(nats.store, context, input);
  await nats.seed([
    { ...fixtureEvent('removed', 'member-alice', 'member.removed'), data: {
      memberId: ActorId.Alice, removedBy: AccessRole.Admin,
    } },
    { ...fixtureEvent('invited-again', 'member-alice', SharedEvent.MemberInvited), data: {
      memberId: ActorId.Alice, invitationId: 'next-invite', role: AccessRole.Member,
      email: 'alice@example.test', invitedBy: AccessRole.Admin,
    } },
  ]);
  const before = await nats.store.head(subject);
  await expectRefusal(input, 'Active silo membership required');
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(subject, before + 1))
    rows.push(row);

  /** Recognise any new turn admitted after membership ended. */
  function isStart(row: typeof rows[number])
  {
    return row.event.type === SharedEvent.ComputerStarted;
  }
  assert.equal(rows.some(isStart), false);
}
it.each(removedTurnCases)(
  'refuses personal turn admission after removal and invitation, repeated start=%s',
  refusesRemovedTurnRequester);

/** Allow tests to observe file operations without replacing the filesystem. */
async function filesystem(importOriginal: () => Promise<typeof import('node:fs')>)
{
  const original = await importOriginal();
  return { ...original };
}

/** Allow tests to observe process calls without replacing child processes. */
async function processes(importOriginal: () => Promise<typeof import('node:child_process')>)
{
  const original = await importOriginal();
  return { ...original };
}
vi.mock('node:fs', filesystem);
vi.mock('node:child_process', processes);
async function qualifiedStart(change: string)
{
  await setup();
  const keys = personalMemoryKeysFixture();
  const selected = await requiredExecutionMode(AssistantKind.Personal, undefined, 'test');
  assert.equal(selected, Execution.Restricted);
  if (change === publicDirectory) {
    keys.makeDirectoryPublic();
  }
  const mode = change === modeMismatch ? Execution.MemoryFree : selected;
  const request = { ...input, executionMode: mode };
  if (change !== unchanged) {
    await expectRefusal(request);
    return;
  }
  const turnReply = expect(await turnCommand(nats.store, context, request));
  turnReply.toMatchObject({
    executionMode: Execution.Restricted, threadId: 'thread',
  });
  const next = { ...event('next-private', 'conversation-chat', SharedEvent.MessagePosted),
    data: { ...event('next-private', 'conversation-chat', SharedEvent.MessagePosted).data,
      conversationId: 'chat', authorId: ActorId.Alice, authorKind: MessageField.Human,
        contentType: MessageField.Text } };
  await nats.seed([next]);
  const nextTurn = expect(await turnCommand(nats.store, context, { ...request, turnId: 'next-private' }));
  nextTurn
    .toMatchObject({ executionMode: Execution.Restricted, threadId: 'thread' });
}
it.each([unchanged, publicDirectory, modeMismatch])(
  'checks private Memory keys at selection and admission: %s', qualifiedStart);
async function explicitMemoryFree()
{
  await setup();
  const keys = personalMemoryKeysFixture();
  assert.equal(await requiredExecutionMode(AssistantKind.Personal, Execution.MemoryFree, 'test'),
    Execution.MemoryFree);
  keys.makeDirectoryPublic();
  assert.equal(await requiredExecutionMode(AssistantKind.Personal, undefined, 'test'), Execution.MemoryFree);
  await expectRefusal({ ...input, executionMode: Execution.Restricted }, 'Execution mode mismatch');
}
it('keeps an explicit memory-free choice and refuses unqualified restricted admission',
  explicitMemoryFree);
