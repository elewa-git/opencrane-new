/** @file Verify which side conversation reports a shared assistant may use. */
import assert from 'node:assert/strict';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { afterEach, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import { event, natsFixture } from '@opencrane/event-store/testing';

import { recordReport } from '../../../src/chat/reports/reports.ts';
import { sharedContext } from '@opencrane/conversations-context/shared';
import * as commands from '@opencrane/conversations/commands';
import { turnContextFor, TurnContextUnavailable } from '@opencrane/conversations/turn-context';

/** Keep the recorded values independent of the code that validates a shared reply. */
const Saved = {
  Restricted: 'restricted',
  Reply: 'agent.message_completed',
  Server: 'opencrane-server',
  AgentSession: 'agent_session',
  NextInput: 'next',
  TurnStarted: 'agent.turn_started',
  SharedChild: 'shared_child',
  SharedOnly: 'shared_only',
  SharedError: 'Shared context unavailable',
  PrivateError: 'Private context unavailable',
  Human: 'human',
  Text: 'text',
  Completed: 'completed',
  Participant: 'bob',
  ExcludedText: 'excluded-canary',
  Posted: 'message.posted',
  Unfinished: 'unfinished',
  Incomplete: 'not_completed',
  Failed: 'failed',
  TurnFailed: 'agent.turn_failed',
} as const;

let nats: Awaited<ReturnType<typeof natsFixture>>;
const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
const admitted = { assistantId: 'assistant', computerId: 'computer', conversationId: 'child',
  turnId: 'input', requesterId: 'alice', threadId: 'shared-thread', task: 'chat_turn',
  executionMode: Saved.Restricted, sharingClass: 'shared_only' };
const output = { assistantId: 'assistant', conversationId: 'child', turnId: 'input',
  requesterId: 'alice', threadId: 'shared-thread', executionMode: Saved.Restricted,
  type: Saved.Reply, messageId: 'reply', text: 'Shared answer',
  sequence: 1, previousSequence: 0 };

async function close()
{
  await nats?.close();
}
afterEach(close);

async function setup(start: EventPayload | undefined, source: string = Saved.Server, shared = true)
{
  nats = await natsFixture();

  const session = { conversationId: 'child', createdBy: 'alice', mode: Saved.AgentSession,
    assistantId: 'assistant', payingGroupId: 'sales' };
  const child = { ...session, contextKind: Saved.SharedChild,
    initialJoins: [{ participantId: 'alice', parentJoinEventId: 'join', parentJoinPosition: 1 }],
    origin: { parentConversationId: 'parent', sourceMessageId: 'source', sourcePosition: 2,
      intentEventId: 'intent', intentPosition: 3, requestId: 'request', firstInputId: 'input' } };
  const creation = shared ? child : session;
  const message = { conversationId: 'child', authorId: 'alice', authorKind: Saved.Human,
    contentType: Saved.Text, ...({ utterance: 'Shared question' }) };
  const rows = [
    { ...event('created', 'conversation-child', 'conversation.created'), data: creation },
    { ...event('input', 'conversation-child', Saved.Posted), data: message },
  ];
  await nats.seed(rows);
  if (start) {
    const saved = { ...event('start', 'computer-assistant', 'computer.turn_started'),
      source, data: start };
    await nats.seed([saved]);
  }
}

const historyFailures = [
  { shared: true, reason: Saved.SharedError },
  { shared: false, reason: Saved.PrivateError },
];

async function refusesMalformedHistory(test: typeof historyFailures[number])
{
  await setup(undefined, Saved.Server, test.shared);
  const options = { store: nats.store, silo: context.silo };
  const sharingClass = test.shared ? Saved.SharedOnly : undefined;
  const binding = { requesterId: admitted.requesterId, executionMode: Saved.Restricted, sharingClass };
  const rows = await commands.chatHistory(nats.store, context.silo, admitted.conversationId);
  const posted = rows[1];
  assert.ok(posted);
  assert.equal(posted.event.type, Saved.Posted);
  // A symbol cannot be stored in JSON. Supply it after reading the real history.
  const data: EventPayload = {};
  const invalidKey = Symbol('invalid field');
  const property = { value: true, enumerable: true };
  Object.defineProperty(data, invalidKey, property);
  const previous = { ...posted.event, id: 'previous', data };
  const earlier = { sequence: posted.sequence - 1, event: previous };
  const history = vi.spyOn(commands, 'chatHistory');
  history.mockResolvedValue([earlier, ...rows]);
  try {
    await turnContextFor(options, admitted, binding);
    assert.fail('Expected the invalid event field to prevent admission');
  } catch (error) {
    assert.ok(error instanceof TurnContextUnavailable);
    assert.equal(error.message, test.reason);
    assert.ok(error.cause instanceof ZodError);
  } finally {
    history.mockRestore();
  }
}
const unavailableContexts = it.each(historyFailures);
unavailableContexts('keeps the event field error behind $reason', refusesMalformedHistory);

const refusals = [
  { name: 'no admitted start', start: undefined, patch: {} },
  { name: 'a private thread', start: admitted, patch: { threadId: 'private-thread' } },
  { name: 'no reported thread', start: admitted, patch: { threadId: undefined } },
  { name: 'a private turn', start: { ...admitted, turnId: 'private-input' }, patch: {} },
  { name: 'a private saved class', start: { ...admitted, sharingClass: undefined }, patch: {} },
  { name: 'another conversation', start: { ...admitted, conversationId: 'private' }, patch: {} },
  { name: 'another computer', start: { ...admitted, computerId: 'other' }, patch: {} },
  { name: 'another requester', start: { ...admitted, requesterId: Saved.Participant }, patch: {} },
  { name: 'a supplied output class', start: admitted, patch: { sharingClass: 'shared_only' } },
];
async function refusesOutput(test: typeof refusals[number])
{
  await setup(test.start);
  const report = { ...output, ...test.patch };
  const reportAttempt = expect(recordReport(nats.store, context, report));
  await reportAttempt.rejects.toThrow();
  const savedHistory = expect(await commands.chatHistory(nats.store, 'test', 'child'));
  savedHistory.toHaveLength(2);
}
const refusedStarts = it.each(refusals);
refusedStarts('refuses child output with $name before saving text', refusesOutput);

async function refusesUntrustedStart()
{
  await setup(admitted, 'computer-bridge');
  const outputAttempt = expect(recordReport(nats.store, context, output));
  await outputAttempt.rejects.toThrow();
  const savedHistory = expect(await commands.chatHistory(nats.store, 'test', 'child'));
  savedHistory.toHaveLength(2);
}
it('refuses output when the first saved start was not admitted by the server', refusesUntrustedStart);

async function acceptsOutputAndReplay()
{
  await setup(admitted);
  assert.equal(await recordReport(nats.store, context, output), 'recorded');
  const closed = { ...event('close', 'computer-assistant', 'computer.turn_closed'),
    data: { ...admitted, status: Saved.Completed } };
  await nats.seed([closed]);
  assert.equal(await recordReport(nats.store, context, output), 'duplicate');
  const changed = { ...output, text: 'Substituted private text' };
  const changedAttempt = expect(recordReport(nats.store, context, changed));
  await changedAttempt.rejects.toThrow();
  const next = { ...output, sequence: 2, previousSequence: 1 };
  const nextAttempt = expect(recordReport(nats.store, context, next));
  await nextAttempt.rejects.toThrow();
  const savedHistory = expect(await commands.chatHistory(nats.store, 'test', 'child'));
  savedHistory.toHaveLength(3);
}
it('saves admitted shared output and only accepts its exact replay after closure',
  acceptsOutputAndReplay);

async function selectsCompletedSharedExchanges()
{
  await setup(admitted);
  const rows = await commands.chatHistory(nats.store, 'test', 'child');
  let sequence = rows.at(-1)!.sequence;
  function save(type: string, turnId: string, text?: string, authorId: string = Saved.Participant)
  {
    const data = { conversationId: 'child', turnId, authorId, authorKind: Saved.Human,
      contentType: Saved.Text, ...({ utterance: text ?? Saved.ExcludedText }) };
    sequence++;
    const id = type === Saved.Posted ? turnId : `history-${sequence}`;
    const saved = { ...event(id, 'conversation-child', type), data };
    const row = { sequence, event: saved };
    rows.push(row);
  }
  save(Saved.Reply, 'input', 'Shared answer');
  save('agent.turn_completed', 'input');
  for (const type of ['agent.message_delta', 'agent.reasoning_summarised', 'agent.command_ran',
    'agent.tool_call_finished', 'approval.decided', 'file.uploaded']) {
    save(type, 'input');
  }
  for (const type of [Saved.Unfinished, Saved.TurnFailed, 'agent.turn_stop_requested',
    'agent.output_lost']) {
    save(Saved.Posted, type);
    save(Saved.Reply, type);
    if (type !== Saved.Unfinished) {
      save(type, type);
      save('agent.turn_completed', type);
    }
  }
  save(Saved.Posted, Saved.NextInput, 'New input');
  save(Saved.TurnStarted, Saved.NextInput);
  function isCurrent(row: typeof rows[number])
  {
    return row.event.id === Saved.NextInput;
  }
  const message = rows.find(isCurrent)!;
  const expected = sharedContext(rows, message);
  const expectedExchangesFirstCheck = expect(expected?.exchanges[0]);
  expectedExchangesFirstCheck.toMatchObject({ member: 'Shared question',
    assistant: ['Shared answer'] });
  const expectedExchangesCheck = expect(expected?.exchanges);
  expectedExchangesCheck.toHaveLength(5);
  for (const exchange of expected!.exchanges.slice(1)) {
    const exchangeFields = expect(Object.keys(exchange));
    exchangeFields.toEqual(['at', 'outcome']);
    const exchangeCheck = expect(exchange);
    exchangeCheck.toMatchObject({ outcome: Saved.Incomplete });
  }
  save(Saved.Reply, 'input', 'excluded-canary-late');
  const rebuilt = structuredClone(rows);
  const rebuiltContext = expect(sharedContext(rebuilt, message));
  rebuiltContext.toEqual(expected);
  assert.equal(sharedContext(rows, rows[1]!), undefined);
}
it('rebuilds completed shared exchanges and time-only unfinished records at the saved start',
  selectsCompletedSharedExchanges);

async function boundsSharedExchanges()
{
  await setup(admitted);
  const rows = await commands.chatHistory(nats.store, 'test', 'child');
  const first = rows[1]!;
  for (let index = 0; index < 4; index++) {
    const id = `large-${index}`;
    const content = ({ utterance: `${index}${'界'.repeat(3000)}` });
    const message = { ...first, sequence: index * 3 + 10,
      event: { ...first.event, id, data: { conversationId: 'child', authorId: Saved.Participant,
        authorKind: Saved.Human, contentType: Saved.Text, ...content } } };
    rows.push(message, { sequence: index * 3 + 11,
      event: { ...event(`done-${index}`, 'conversation-child', 'agent.turn_completed'),
        data: { turnId: id } } });
  }
  const current = { ...first, sequence: 30, event: { ...first.event, id: 'current' } };
  const result = sharedContext(rows, current);
  assert.equal(result?.omittedExchanges, 3);
  const resultExchangesCheck = expect(result?.exchanges);
  resultExchangesCheck.toHaveLength(2);
  const resultExchangesFirstCheck = expect(result?.exchanges[0]);
  resultExchangesFirstCheck.toMatchObject({ member: `2${'界'.repeat(3000)}` });
  const encodedSize = expect(Buffer.byteLength(JSON.stringify(result)));
  encodedSize.toBeLessThanOrEqual(24 * 1024);
}
it('keeps newest whole shared exchanges within 24 KiB and counts omissions', boundsSharedExchanges);

async function acceptsRefusalBeforeThreadCreation()
{
  await setup(undefined);
  const { threadId: _threadId, ...binding } = admitted;
  const close = {
    ...event('refused', 'computer-assistant', 'computer.turn_closed'),
    source: Saved.Server,
    data: { ...binding, status: Saved.Failed },
  };
  await nats.seed([close]);
  const failure = {
    assistantId: binding.assistantId,
    conversationId: binding.conversationId,
    turnId: binding.turnId,
    requesterId: binding.requesterId,
    executionMode: binding.executionMode,
    type: Saved.TurnFailed,
    sequence: 1,
    previousSequence: 0,
  };
  assert.equal(await recordReport(nats.store, context, failure), 'recorded');
  assert.equal(await recordReport(nats.store, context, failure), 'duplicate');
  const rows = await commands.chatHistory(nats.store, 'test', binding.conversationId);
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(3);
  assert.equal(rows.at(-1)?.event.type, failure.type);
}

it('accepts the matching failure when Server refused a shared turn before creating a thread',
  acceptsRefusalBeforeThreadCreation);

const refusalBindingCases = [
  { name: 'no saved thread for a reported thread', saved: true, patch: { threadId: undefined } },
  { name: 'no saved refusal', saved: false, patch: {} },
  { name: 'another computer', saved: true, patch: { computerId: 'other' } },
  { name: 'another conversation', saved: true, patch: { conversationId: 'other' } },
  { name: 'another turn', saved: true, patch: { turnId: 'other' } },
  { name: 'another requester', saved: true, patch: { requesterId: Saved.Participant } },
  { name: 'another thread', saved: true, patch: { threadId: 'other' } },
  { name: 'a private refusal', saved: true, patch: { sharingClass: undefined } },
  { name: 'a completed turn', saved: true, patch: { status: Saved.Completed } },
];
async function rejectsUnboundFailure(testCase: typeof refusalBindingCases[number])
{
  await setup(undefined);
  if (testCase.saved) {
    const close = { ...event('refused', 'computer-assistant', 'computer.turn_closed'),
      source: Saved.Server, data: { ...admitted, status: Saved.Failed, ...testCase.patch } };
    await nats.seed([close]);
  }
  const failure = { assistantId: 'assistant', conversationId: 'child', turnId: 'input',
    requesterId: 'alice', threadId: 'shared-thread', executionMode: Saved.Restricted,
    type: Saved.TurnFailed, sequence: 1, previousSequence: 0 };
  const failureAttempt = expect(recordReport(nats.store, context, failure));
  await failureAttempt.rejects.toThrow();
  const savedHistory = expect(await commands.chatHistory(nats.store, 'test', 'child'));
  savedHistory.toHaveLength(2);
}
const unboundFailures = it.each(refusalBindingCases);
unboundFailures('rejects a shared terminal failure with $name', rejectsUnboundFailure);

async function rejectsUntrustedRefusal()
{
  await setup(undefined);
  const close = { ...event('refused', 'computer-assistant', 'computer.turn_closed'),
    source: 'computer-bridge', data: { ...admitted, status: Saved.Failed } };
  await nats.seed([close]);
  const failure = { assistantId: 'assistant', conversationId: 'child', turnId: 'input',
    requesterId: 'alice', threadId: 'shared-thread', executionMode: Saved.Restricted,
    type: Saved.TurnFailed, sequence: 1, previousSequence: 0 };
  const failureAttempt = expect(recordReport(nats.store, context, failure));
  await failureAttempt.rejects.toThrow();
  const savedHistory = expect(await commands.chatHistory(nats.store, 'test', 'child'));
  savedHistory.toHaveLength(2);
}
it('rejects a shared terminal failure when the refusal was not saved by the server',
  rejectsUntrustedRefusal);
