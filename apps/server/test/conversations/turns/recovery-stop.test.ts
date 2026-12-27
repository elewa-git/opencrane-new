/** @file Preserve the first reason a reply ended across a Stop request, restart and replay. */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';

import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { chatDisplayData, hasDisplayText } from '@opencrane/conversations/display';
import { natsFixture } from '@opencrane/event-store/testing';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { chatRowSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';

import { recoveryComputer } from '../../../../computer/test/support/bridge/recovery.ts';
import { replayConversation } from '../../../../web/test/conversations/replay-conversation.ts';
import { recordReport } from '../../../src/chat/reports/reports.ts';
import { ActorId, Execution, WorkStatus } from '../examples.ts';

const credentialLifetimeMs = 60_000;
const person = { silo: 'test', memberId: ActorId.Alice };
const context = { silo: person.silo, computerId: 'computer', assistantId: 'assistant' };
const partialText = 'Partial reply before Stop';

/** Choose the moment when the model fails in relation to the user's request. */
const StopOrder = {
  /** Restart before the Computer receives Stop. */
  Restart: 'restart',
  /** Fail the model when stopping the turn removes its access. */
  StopFirst: 'stop_then_failure',
  /** Fail the model before Stop reaches the Computer. */
  FailureFirst: 'failure_then_stop',
} as const;

/** Pin the reason visible after the Computer journal has been replayed. */
const EndReason = {
  /** Recover an unfinished reply from the journal. */
  Restart: 'bridge_restarted',
  /** End a reply on the member's request. */
  Stop: 'stop_interrupted',
  /** Report the original model failure. */
  Model: 'model_error',
} as const;

const stopped = 'stopped';
const stopOrderCases = [
  { order: StopOrder.Restart, reason: EndReason.Restart, state: WorkStatus.Failed },
  { order: StopOrder.StopFirst, reason: EndReason.Stop, state: stopped },
  { order: StopOrder.FailureFirst, reason: EndReason.Model, state: WorkStatus.Failed },
] as const;

type StopOrderCase = typeof stopOrderCases[number];
type Store = Awaited<ReturnType<typeof natsFixture>>['store'];

/** Use the same driver for a live reply and for reading its journal after a restart. */
function startComputer(directory: string)
{
  const operations: string[] = [];
  let failOnRemoval = false;

  /** Record whether the runner tries a second interruption after the turn has ended. */
  function rpc(method: string)
  {
    operations.push(method);
    const response = { thread: { id: 'thread' }, turn: { id: 'codex-turn' } };
    return Promise.resolve(response);
  }

  /** Deliver the failing completion at the point selected by the test. */
  function modelFailed()
  {
    operations.push('model_failed');
    const terminal = { id: 'codex-turn', status: WorkStatus.Failed };
    const params = { threadId: 'thread', turn: terminal };
    const notification = { method: 'turn/completed', params };
    computer.runner.complete(notification);
  }

  /** Trigger the model failure once, as access is withdrawn during Stop. */
  function grant(_thread: string, _conversation: string, token: string)
  {
    if (!token && failOnRemoval) {
      failOnRemoval = false;
      operations.push('access_removed');
      modelFailed();
    }
    return Promise.resolve();
  }

  /** Issue a test credential valid for one minute. */
  function credential()
  {
    return { value: 'computer', expiresAt: Date.now() + credentialLifetimeMs };
  }

  const driver = { journal: `${directory}/reports`, rpc, grant, credential };
  const computer = recoveryComputer(driver);

  /** Recreate a crash or deliver Stop and verify the last operations in their original order. */
  async function deliverStop(order: StopOrderCase['order'])
  {
    if (order === StopOrder.Restart) {
      computer.restart();
    } else {
      failOnRemoval = order === StopOrder.StopFirst;
      operations.push('stop_received');
      const interrupt = { turnId: 'message', conversationId: 'chat' };
      await computer.runner.interrupt(interrupt);
      let ending = ['model_failed', 'stop_received'];
      if (order === StopOrder.StopFirst) {
        ending = ['stop_received', 'access_removed', 'model_failed'];
      }
      assert.deepEqual(operations.slice(-ending.length), ending);
    }
    assert.equal(operations.includes('turn/interrupt'), false);
  }

  return { computer, modelFailed, deliverStop };
}

/** Present each event to Web with the same display fields as a live chat row. */
function displayRow(row: Awaited<ReturnType<typeof chatHistory>>[number])
{
  const event = row.event;
  const displayData = chatDisplayData(event.type, event.data);
  let data = displayData;
  if (hasDisplayText(event.type)) {
    data = { ...displayData, text: conversationUtteranceSchema.parse(event.data) };
  }
  const display = { id: event.id, position: row.sequence, type: event.type, time: event.time, data };
  return chatRowSchema.parse(display);
}

/** Start a real turn and record one partial reply before the interruption. */
async function savePartialReply(store: Store, computer: ReturnType<typeof recoveryComputer>)
{
  const { reports, runner } = computer;

  /** Wait for the start report before acknowledging its sequence. */
  function hasStartReport()
  {
    assert.equal(reports.length, 1);
  }

  const create = { id: 'create', conversationId: 'chat', assistantId: 'assistant' };
  await chatCommand(store, person, create);
  const message = {
    id: 'message', conversationId: 'chat', text: 'Reply', executionMode: Execution.MemoryFree,
  };
  await chatCommand(store, person, message);
  const turn = {
    ...message, assistantId: context.assistantId, requesterId: person.memberId,
    token: 'initial', expiresAt: Date.now() + credentialLifetimeMs,
  };
  const starting = computer.start(turn);
  await vi.waitFor(hasStartReport);
  const startReport = reports[0];
  assert.ok(startReport, 'Missing start report');
  assert.equal(await recordReport(store, context, startReport), 'recorded');
  const grantReply = { token: 'fresh', expiresAt: Date.now() + credentialLifetimeMs };
  runner.acknowledge(startReport.sequence, grantReply);
  await starting;
  const params = { threadId: 'thread', itemId: 'reply', delta: partialText };
  const partialReply = { method: 'item/agentMessage/delta', params };
  runner.complete(partialReply);
  const partialReport = reports[1];
  assert.ok(partialReport, 'Missing partial reply');
  assert.equal(await recordReport(store, context, partialReport), 'recorded');
  return partialReport.sequence;
}

/** Compare the reply, the interruption notice and the tool list before and after reload. */
function compareReplies(testCase: StopOrderCase, liveRows: ChatRow[], reloadRows: ChatRow[])
{
  const live = replayConversation(liveRows, person.memberId, 'message');
  const reloaded = replayConversation(reloadRows, person.memberId);
  const reloadedTurns = expect(reloaded.turns);
  reloadedTurns.toEqual(live.turns);
  const expectedTurn = { state: testCase.state, text: partialText, reason: testCase.reason };
  const label = testCase.reason === EndReason.Model ? 'Reply incomplete' : 'Reply failed';
  const failedTools = [{ label, detail: 'Run interrupted', failed: true }];
  for (const { latest } of [live, reloaded]) {
    const visibleTurn = expect.soft(latest);
    visibleTurn.toMatchObject(expectedTurn);
    const visibleTools = expect.soft(latest.tools);
    if (testCase.state === stopped) {
      visibleTools.toEqual([]);
    } else {
      visibleTools.toMatchObject(failedTools);
    }
  }
}

/** Replay one terminal report twice and confirm that its first cause is visible after reload. */
async function keepsTerminalOutcome(testCase: StopOrderCase)
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/recovery-stop-`);
  const { store } = nats;
  try {
    const { computer, deliverStop, modelFailed } = startComputer(directory);
    const sequence = await savePartialReply(store, computer);
    if (testCase.order === StopOrder.FailureFirst) {
      modelFailed();
    }
    const stop = { id: 'stop', conversationId: 'chat', stopTurnId: 'message' };
    await chatCommand(store, person, stop);
    const beforeRestart = await chatHistory(store, person.silo, 'chat');
    const liveRows = beforeRestart.map(displayRow);
    const pending = replayConversation(liveRows, person.memberId, 'message');
    assert.equal(pending.latest.state, 'stopping');
    await deliverStop(testCase.order);
    const replayed = computer.replayAfter(sequence);
    assert.equal(replayed.length, 1);
    const failure = replayed[0];
    assert.ok(failure);
    assert.equal(await recordReport(store, context, failure), 'recorded');
    assert.equal(await recordReport(store, context, failure), 'duplicate');
    const afterRestart = await chatHistory(store, person.silo, 'chat');
    const terminal = afterRestart.at(-1);
    assert.ok(terminal);
    liveRows.push(displayRow(terminal));
    const reloadRows = afterRestart.map(displayRow);
    compareReplies(testCase, liveRows, reloadRows);
    assert.equal(failure.reason, testCase.reason);
  } finally {
    await nats.close();
    const cleanup = { recursive: true, force: true };
    await rm(directory, cleanup);
  }
}

it.each(stopOrderCases)(
  'keeps the first terminal cause live and after reload: $order', keepsTerminalOutcome,
);
