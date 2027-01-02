import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { uploadJourney } from './upload-journey.ts';

const server = 'http://example.invalid';
const headers = { origin: server, cookie: 'fixture' };
const conversationId = 'fixture-conversation';
const fileId = 'fixture-file';
const textPath = 'uploads/fixture-conversation/fixture-file/project.txt';
const conversationUrl = `${server}/api/conversations/${conversationId}`;

type ReplyRow = Pick<ChatRow, 'type' | 'data'>;

type PollClock = { deliveredAt: number; firstPollAt: number };
const quickDelivery = { deliveredAt: 0, firstPollAt: 1 };

function historyRow(reply: ReplyRow, index: number): ChatRow {
  const position = index + 1;
  return { ...reply, id: `fixture-event-${position}`, position, time: '2026-12-14T12:00:00Z' };
}

function chatHistoryFixture(replies: ReplyRow[]) {
  const rows = replies.map(historyRow);
  return { rows, position: rows.length, generation: 1, computerState: 'ready' as const };
}

function setUpUpload(
  context: TestContext,
  historyReply: (turnId: string) => ReplyRow[] | Response,
  clock: PollClock = quickDelivery,
) {
  let now = 0;
  let polls = 0;
  let turnId: string | undefined;

  function readClock() {
    return now;
  }

  function fetchFixture(input: string | URL | Request, init?: RequestInit) {
    if (input === `${conversationUrl}/files`) {
      if (init?.method === 'POST') {
        const name = new Headers(init.headers).get('x-file-name');
        if (name === 'project.pdf') {
          return Promise.resolve(Response.json({ fileId }, { status: 201 }));
        }
        assert.equal(name, 'eicar.txt');
        return Promise.resolve(new Response('malware detected', { status: 422 }));
      }
      now = clock.deliveredAt;
      const rows = [{ fileId, status: 'delivered', textPath }];
      return Promise.resolve(Response.json({ rows }));
    }

    assert.equal(input, `${conversationUrl}/messages`);
    if (init?.method === 'POST') {
      assert(typeof init.body === 'string');
      const command: unknown = JSON.parse(init.body);
      assert(typeof command === 'object' && command !== null);
      assert('id' in command && typeof command.id === 'string');
      assert('text' in command && typeof command.text === 'string');
      assert(command.text.includes(`/workspace/${textPath}`));
      turnId = command.id;
      return Promise.resolve(new Response(null, { status: 200 }));
    }

    assert(turnId);
    polls += 1;
    assert(polls <= 2, 'Unexpected repeat history poll');
    // Expire the clock if the journey polls again after seeing the outcome.
    now = polls === 1 ? clock.firstPollAt : 120_000;
    const history = historyReply(turnId);
    if (history instanceof Response) return Promise.resolve(history);
    return Promise.resolve(Response.json(chatHistoryFixture(history)));
  }

  function pollCount() {
    return polls;
  }

  context.mock.method(Date, 'now', readClock);
  context.mock.method(globalThis, 'fetch', fetchFixture);
  return pollCount;
}

async function reportsMatchingPdfFailureOnFirstPoll(context: TestContext) {
  function failedTurn(turnId: string): ReplyRow[] {
    return [{ type: 'agent.turn_failed', data: { turnId, reason: 'model_error' } }];
  }

  const pollCount = setUpUpload(context, failedTurn);
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'PDF answer failed (model_error)',
  });
  assert.equal(pollCount(), 1);
}

async function reportsUnknownFailureSafely(context: TestContext) {
  function failedTurn(turnId: string): ReplyRow[] {
    return [{
      type: 'agent.turn_failed',
      data: { turnId, reason: 'unknown_reason', text: 'private provider detail' },
    }];
  }

  const pollCount = setUpUpload(context, failedTurn);
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'PDF answer failed',
  });
  assert.equal(pollCount(), 1);
}

async function reportsMissingFailureReasonSafely(context: TestContext) {
  function failedTurn(turnId: string): ReplyRow[] {
    return [{ type: 'agent.turn_failed', data: { turnId } }];
  }

  const pollCount = setUpUpload(context, failedTurn);
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'PDF answer failed',
  });
  assert.equal(pollCount(), 1);
}

async function ignoresAnotherTurnFailure(context: TestContext) {
  function completedTurn(turnId: string): ReplyRow[] {
    return [
      {
        type: 'agent.turn_started',
        data: { conversationId, assistantId: 'fixture-assistant', turnId: 'other-turn' },
      },
      { type: 'agent.turn_failed', data: { turnId: 'other-turn', reason: 'model_error' } },
      { type: 'agent.message_completed', data: { turnId, text: 'The code is Willow-47.' } },
      { type: 'agent.turn_completed', data: { turnId } },
    ];
  }

  const pollCount = setUpUpload(context, completedTurn);
  const uploaded = await uploadJourney(server, headers, conversationId);
  assert.deepEqual(uploaded, {
    path: `/workspace/uploads/${conversationId}/${fileId}/project.pdf`,
    textPath: `/workspace/${textPath}`,
  });
  assert.equal(pollCount(), 1);
}

async function rejectsWrongAnswer(context: TestContext) {
  function completedTurn(turnId: string): ReplyRow[] {
    return [
      {
        type: 'agent.message_completed',
        data: { turnId: 'other-turn', text: 'The code is Willow-47.' },
      },
      { type: 'agent.message_completed', data: { turnId, text: 'The code is Willow-17.' } },
      { type: 'agent.turn_completed', data: { turnId } },
    ];
  }

  const pollCount = setUpUpload(context, completedTurn);
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'Completed PDF answer did not contain Willow-47',
  });
  assert.equal(pollCount(), 1);
}

async function sharesDeliveryDeadline(context: TestContext) {
  function pendingTurn(): ReplyRow[] {
    return [{ type: 'agent.turn_failed', data: { turnId: 'other-turn', reason: 'model_error' } }];
  }

  const pollCount = setUpUpload(context, pendingTurn, {
    deliveredAt: 119_999,
    firstPollAt: 120_000,
  });
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'PDF answer timed out',
  });
  assert.equal(pollCount(), 1);
}

async function rejectsMalformedHistory(context: TestContext) {
  function malformedHistory(turnId: string) {
    const history = chatHistoryFixture([
      { type: 'agent.message_completed', data: { turnId, text: 'The code is Willow-47.' } },
      { type: 'agent.turn_completed', data: { turnId } },
    ]);
    const answer = history.rows[0];
    assert(answer);
    const malformedAnswer = { ...answer, position: 'private malformed row value' };
    const rows = [malformedAnswer, ...history.rows.slice(1)];
    return Response.json({ ...history, rows });
  }

  const pollCount = setUpUpload(context, malformedHistory);
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'Invalid PDF answer history',
  });
  assert.equal(pollCount(), 1);
}

async function rejectsUnreadableHistory(context: TestContext) {
  function unreadableHistory() {
    return new Response('<p>Private invalid response</p>', { status: 200 });
  }

  const pollCount = setUpUpload(context, unreadableHistory);
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'Invalid PDF answer history',
  });
  assert.equal(pollCount(), 1);
}

async function reportsHistoryStatusAndCancelsBody(context: TestContext) {
  let cancelled = false;

  function sendErrorPage(controller: ReadableStreamDefaultController<Uint8Array>) {
    const body = new TextEncoder().encode('<p>Private error page</p>');
    controller.enqueue(body);
    controller.close();
  }

  function cancelErrorPage() {
    cancelled = true;
  }

  const body = new ReadableStream({ start: sendErrorPage, cancel: cancelErrorPage });
  const errorPage = new Response(body, { status: 503 });

  function unavailableHistory() {
    return errorPage;
  }

  const pollCount = setUpUpload(context, unavailableHistory);
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'PDF answer history returned HTTP 503',
  });
  assert(cancelled, 'The unread error response should be cancelled');
  assert.equal(pollCount(), 1);
}

async function reportsHistoryStatusWhenBodyCannotBeCancelled(context: TestContext) {
  function refuseCancellation() {
    throw new Error('private response stream failure');
  }

  const body = new ReadableStream({ cancel: refuseCancellation });
  const errorPage = new Response(body, { status: 503 });

  function unavailableHistory() {
    return errorPage;
  }

  const pollCount = setUpUpload(context, unavailableHistory);
  await assert.rejects(uploadJourney(server, headers, conversationId), {
    message: 'PDF answer history returned HTTP 503',
  });
  assert.equal(pollCount(), 1);
}

void test('reports the matching PDF turn failure on the first poll',
  reportsMatchingPdfFailureOnFirstPoll);
void test('reports a fixed diagnosis for an unknown failure reason', reportsUnknownFailureSafely);
void test('reports a fixed diagnosis when a failed turn lacks a reason',
  reportsMissingFailureReasonSafely);
void test('accepts the completed PDF answer after a different turn failed', ignoresAnotherTurnFailure);
void test('rejects a completed PDF answer with the wrong code even if another turn has it',
  rejectsWrongAnswer);
void test('keeps the upload deadline when the matching PDF turn has no outcome',
  sharesDeliveryDeadline);
void test('rejects a malformed row even when the expected answer is present',
  rejectsMalformedHistory);
void test('rejects an unreadable reply without exposing the response body', rejectsUnreadableHistory);
void test('reports the history HTTP status and cancels the unread response body',
  reportsHistoryStatusAndCancelsBody);
void test('keeps the history HTTP status when response stream cancellation fails',
  reportsHistoryStatusWhenBodyCannotBeCancelled);
