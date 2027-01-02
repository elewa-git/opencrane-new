/** @file Keep earlier assistant exchanges within the privacy and size rules for each session. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import { maximumBytes } from '@opencrane/conversations-context/exchanges';
import { privateContext } from '@opencrane/conversations-context/private';
import { sharedContext } from '@opencrane/conversations-context/shared';

// Deliberately independent of the production event names and choices.
const wire = {
  Posted: 'message.posted',
  Started: 'agent.turn_started',
  Completed: 'agent.turn_completed',
  Failed: 'agent.turn_failed',
  StopRequested: 'agent.turn_stop_requested',
  OutputLost: 'agent.output_lost',
  Replied: 'agent.message_completed',
  Memory: 'agent.memory_context_recorded',
  Requester: 'alice',
  Human: 'human',
  Text: 'text',
  Markdown: 'markdown',
  NotCompleted: 'not_completed',
} as const;
const expectedBytes = 24 * 1024;
const secondsPerMinute = 60;

function row(sequence: number, type: string, data: EventPayload, id = `row-${sequence}`)
{
  const initial = { conversationId: 'private', turnId: 'test' };
  const event = envelope('test', 'conversation-private', wire.Completed, initial, id);
  event.type = type;
  event.data = data;
  const seconds = String(sequence % secondsPerMinute);
  const stamp = seconds.padStart(2, '0');
  event.time = `2026-10-05T00:00:${stamp}Z`;
  return { sequence, event } satisfies StoredEvent;
}

function message(sequence: number, text: string, authorId: string = wire.Requester)
{
  const input = { authorKind: wire.Human, authorId, utterance: text };
  return row(sequence, wire.Posted, input);
}

function reply(sequence: number, turnId: string, text: string)
{
  const output = { turnId, utterance: text };
  return row(sequence, wire.Replied, output);
}

function finish(sequence: number, turnId: string, type: string = wire.Completed)
{
  return row(sequence, type, { turnId });
}

function keepsRequesterReplies()
{
  const first = message(1, 'member-canary');
  const rows = [first, message(2, 'bob-canary', 'bob'), reply(3, first.event.id, 'reply-one'),
    reply(4, first.event.id, 'reply-two'), finish(5, first.event.id)];
  const ignored = ['agent.message_delta', 'agent.reasoning_summarised', 'agent.command_ran',
    'file.uploaded', 'file.delivered', 'approval.decided', 'decision.recorded'];
  for (const [index, type] of ignored.entries()) {
    const data = { turnId: first.event.id, text: `${type}-canary` };
    rows.push(row(index + 6, type, data));
  }
  const result = privateContext(rows, message(20, 'current-canary'), 'alice');
  const expected = {
    at: first.event.time, member: 'member-canary', assistant: ['reply-one', 'reply-two'],
  };
  assert.deepEqual(result, { exchanges: [expected], omittedExchanges: 0 });
  const serialised = JSON.stringify(result);
  assert.equal(serialised.includes('bob-canary'), false);
  for (const type of ignored)
    assert.equal(serialised.includes(`${type}-canary`), false);
}

it('keeps only the requester’s messages and completed replies in row order', keepsRequesterReplies);

function hidesIncompleteText()
{
  const rows: StoredEvent[] = [];
  const unfinished = 'unfinished';
  const outcomes = [wire.Failed, wire.StopRequested, unfinished, wire.OutputLost];
  for (const [index, type] of outcomes.entries()) {
    const request = message(index * 4 + 1, `secret-${type}`);
    rows.push(request, reply(index * 4 + 2, request.event.id, `reply-${type}`));
    if (type !== unfinished)
      rows.push(finish(index * 4 + 3, request.event.id, type));
    if (type === wire.OutputLost)
      rows.push(finish(index * 4 + 4, request.event.id));
  }
  const result = privateContext(rows, message(30, 'now'), 'alice');
  assert.ok(result);
  assert.equal(result.exchanges.length, 4);
  for (const exchange of result.exchanges) {
    assert.ok('outcome' in exchange);
    assert.equal(exchange.outcome, wire.NotCompleted);
  }
  assert.doesNotMatch(JSON.stringify(result), /secret-|reply-/u);
}

it('keeps no request text for failed, stopped, unfinished or lost-output turns', hidesIncompleteText);

function matchesLateReplies()
{
  const first = message(1, 'earlier');
  const current = message(2, 'current');
  const rows = [first, current, reply(3, first.event.id, 'late-reply'),
    finish(4, first.event.id), reply(5, current.event.id, 'current-reply'),
    finish(6, current.event.id), message(7, 'future')];
  const actual = privateContext(rows, current, 'alice');
  const expected = { at: first.event.time, member: 'earlier', assistant: ['late-reply'] };
  assert.deepEqual(actual, { exchanges: [expected], omittedExchanges: 0 });
}

it('uses earlier messages even when their replies finish after the current message', matchesLateReplies);

function keepsNewestExchanges()
{
  const rows: StoredEvent[] = [];
  const text = '界'.repeat(3000);
  for (let index = 0; index < 4; index++) {
    const request = message(index * 3 + 1, `member-${index}`);
    rows.push(request, reply(index * 3 + 2, request.event.id, text),
      finish(index * 3 + 3, request.event.id));
  }
  const result = privateContext(rows, message(20, 'now'), 'alice');
  assert.ok(result);
  assert.equal(result.omittedExchanges, 2);
  assert.equal(result.exchanges.length, 2);
  const first = result.exchanges[0];
  assert.ok(first && 'member' in first);
  assert.equal(first.member, 'member-2');
  assert.deepEqual(first.assistant, [text]);
  const serialised = JSON.stringify(result);
  assert.equal(maximumBytes, expectedBytes);
  assert.ok(Buffer.byteLength(serialised) <= expectedBytes);
}

it('takes newest whole exchanges and counts older exchanges omitted at the byte limit',
  keepsNewestExchanges);

function stopsWhenNewestDoesNotFit()
{
  const small = message(1, 'small');
  const big = message(4, 'huge');
  const rows = [small, reply(2, small.event.id, 'small-reply'), finish(3, small.event.id),
    big, reply(5, big.event.id, 'é'.repeat(expectedBytes)), finish(6, big.event.id)];
  const result = privateContext(rows, message(8, 'now'), 'alice');
  assert.deepEqual(result, { exchanges: [], omittedExchanges: 2 });
}

it('omits an oversized newest exchange without taking smaller older exchanges',
  stopsWhenNewestDoesNotFit);

function excludesCurrentAndFuture()
{
  const current = message(1, 'now');
  const result = privateContext([current, message(2, 'future')], current, 'alice');
  assert.equal(result, undefined);
}

it('returns no context when there are no earlier exchanges', excludesCurrentAndFuture);

function excludesRememberedReplies()
{
  const first = message(1, 'earlier');
  const turnId = first.event.id;
  const memory = row(3, wire.Memory, { turnId });
  const rows = [first, reply(2, turnId, 'private'), memory, finish(4, turnId)];
  const result = privateContext(rows, message(5, 'now'), 'alice');
  const expected = { at: first.event.time, member: 'earlier', assistant: [] };
  assert.deepEqual(result, { exchanges: [expected], omittedExchanges: 0 });
}

it('excludes earlier replies from a private turn that later used Memory', excludesRememberedReplies);

function preservesSharedStart()
{
  const previous = row(1, wire.Posted, {
    authorKind: wire.Human, authorId: 'bob', contentType: wire.Markdown, utterance: 'earlier',
  });
  const turnId = previous.event.id;
  const current = message(4, 'now');
  const output = row(2, wire.Replied, { turnId, contentType: wire.Text, utterance: 'answer' });
  const start = row(5, wire.Started, { turnId: current.event.id });
  const late = row(6, wire.OutputLost, { turnId });
  const rows = [previous, output, finish(3, turnId), current, start, late];
  const result = sharedContext(rows, current);
  const expected = { at: previous.event.time, member: 'earlier', assistant: ['answer'] };
  assert.deepEqual(result, { exchanges: [expected], omittedExchanges: 0 });
}

it('keeps shared replies as they stood at the first start', preservesSharedStart);
