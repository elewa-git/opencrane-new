/** @file Deliver Stop before the approval reply that can release a waiting turn. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { conversations } from '@opencrane/projections/conversations';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { databases, until } from '@opencrane/authz/testing';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { history } from '@opencrane/computers-lifecycle';

import { assistantReply, type AssistantReply } from '../../../support/shared-assistant-messages.ts';
import { socketInbox } from '../../../support/sockets/socket-inbox.ts';
import {
  BridgeExample,
} from '../../../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SandboxClient } from '../../../../src/computers/sandbox.ts';
import { watchBridges } from '../../../../src/chat/bridge.ts';
import {
  ActorId, Execution, AssistantKind, SessionFrame, SharedEvent, WorkStatus,
} from '../../examples.ts';
import {
  aliceChat, bobTurn, aliceTurn, computerStream, otherComputer, computerIdExample,
  otherAssistant, noFailure, approvalSettled, nextBobTurn, approvalWaiting, approved,
  budgetLimit, cancelled, approvalCancelled, assistantIdExample,
} from '../../../support/bridge/recovery/examples.ts';
import { bridgeTokens, replayFixture } from '../../../support/bridge/recovery/computer.ts';

/** Start a watched Computer with a pending approval and a separate active turn. */
async function approvalWatcherFixture()
{
  const fixture = await replayFixture();
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const logger = createLogger('bridge-approvals');
  const runner = new ProjectionRunner(db, fixture.store, logger);
  const sockets = new Map<string, import('ws').WebSocket>();
  const frames = new Map<string, AssistantReply[]>();

  /** Keep the actual Computer delivery for later checks. */
  function captureComputer(socket: import('ws').WebSocket,
    request: import('node:http').IncomingMessage)
  {
    const computerId = request.url?.includes('other-computer:8081') ? otherComputer : computerIdExample;
    sockets.set(computerId, socket);
    const inbox = socketInbox(assistantReply);
    frames.set(computerId, inbox.frames);
    socket.on('message', inbox.receive);
  }
  fixture.wss.on('connection', captureComputer);

  /** Record one fixture event at the latest position of its own stream. */
  async function append(subject: string, type: string, data: EventPayload)
  {
    const event = envelope('test', subject, type, data);
    const expectedSequence = await fixture.store.head(subject);
    const command = { event, expectedSequence };
    const result = await fixture.store.append(command);
    assert.equal(result.status, WorkStatus.Appended);
  }
  for (const [assistantId, computerId] of [
    [assistantIdExample, computerIdExample], [otherAssistant, otherComputer],
  ] as const) {
    if (assistantId === otherAssistant) {
      const assistant = { assistantId, ownerId: ActorId.Alice, kind: AssistantKind.Personal };
      await append(`assistant-${assistantId}`, SharedEvent.AssistantCreated, assistant);

      const command = { id: 'create-other', conversationId: 'other', assistantId };
      const member = { silo: 'test', memberId: ActorId.Alice };
      await chatCommand(fixture.store, member, command);
      const message = { id: 'message-other', conversationId: 'other', text: 'Hello' };
      await chatCommand(fixture.store, member, message);
    }
    const claimed = { assistantId, computerId, generation: 1, tokenId: `token:${computerId}` };
    await append(`computer-${assistantId}`, SharedEvent.ComputerClaimed, claimed);
    const ready = { assistantId, computerId, generation: 1, podUid: computerId };
    await append(`computer-${assistantId}`, SharedEvent.ComputerReady, ready);
  }
  const started = {
    conversationId: ActorId.Alice, turnId: aliceTurn, assistantId: assistantIdExample,
      threadId: 'alice-thread',
  };
  await append(aliceChat, SharedEvent.TurnStarted, started);
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + 300_000).toISOString();
  const discovered = {
    checkedAt, expiresAt, serverId: 'fixture', connectionId: 'installed', accountMode: noFailure,
    schemaDigest: catalogueDigest([]), toolCount: 0, tools: [],
  };
  await append('mcp-fixture', 'mcp.server_discovered', discovered);
  const published = { serverId: 'fixture', publishedBy: ActorId.Alice };
  await append('mcp-fixture', 'mcp.server_published', published);
  const approvalId = 'a'.repeat(64);
  const request = {
    approvalId, assistantId: assistantIdExample, conversationId: ActorId.Alice, turnId: aliceTurn,
    requesterId: ActorId.Alice, tool: 'write', serverId: 'fixture', connectionId: 'installed',
    toolRevision: approvalId, schemaDigest: approvalId, profile: noFailure,
    policySequence: await fixture.store.head('mcp-fixture'),
    digestVersion: 'lossless-json-v1', argumentsDigest: approvalId,
    expiresAt: '2099-01-01T00:00:00.000Z', stepUp: false,
    review: 'Saved conversation prose', reviewDigest: approvalId,
  };
  await append(`approval-${approvalId}`, 'tool.approval_requested', request);
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);
  return { fixture, dbs, stop, sockets, frames, work, append };
}

/** Deliver the member’s decision without interrupting work on the other Computer. */
async function wakesApprovalsThroughWatcher()
{
  const setup = await approvalWatcherFixture();
  const { fixture, dbs, stop, sockets, frames, work, append } = setup;
  const approvalId = 'a'.repeat(64);
  const blockedId = 'b'.repeat(64);
  const gate = Promise.withResolvers<number>();
  let blockedReads = 0;

  /** Identify the first request for saved Computer reports on the connection. */
  function isResume(value: AssistantReply)
  {
    return value.type === SessionFrame.Resume;
  }

  /** Recognise the next instruction delivered to the Computer. */
  function computerReceived(computerId: string, isFrame: (value: AssistantReply) => boolean)
  {
    const received = frames.get(computerId);
    return received?.some(isFrame) === true;
  }

  /** Wait for the two independent Computer channels to open. */
  function bothConnected()
  {
    return computerReceived(computerIdExample, isResume) && computerReceived(otherComputer, isResume);
  }

  /** Identify the instruction that releases the pending approval. */
  function isSettlement(value: AssistantReply)
  {
    return value.type === approvalSettled;
  }

  /** Wait for the saved approval to reach the waiting Computer. */
  function decisionArrived()
  {
    return computerReceived(computerIdExample, isSettlement);
  }

  /** Check that the selected read is pending before changing the saved state. */
  function readBlocked()
  {
    return blockedReads === 1;
  }

  /** Identify the new message that should wake the idle Computer. */
  function isNewTurn(value: AssistantReply)
  {
    return value.type === SessionFrame.Turn && value.id === nextBobTurn;
  }

  /** Wait for work posted while the previous conversation was idle. */
  function newTurnArrived()
  {
    return computerReceived(computerIdExample, isNewTurn);
  }

  /** Recognise Server’s acknowledgement of this Computer report. */
  function isReportAck(value: AssistantReply)
  {
    return value.type === SessionFrame.Ack && value.sequence === 1;
  }

  /** Check that Server accepted the report before the next action. */
  function reportAcknowledged()
  {
    return computerReceived(computerIdExample, isReportAck);
  }
  try {
    await until(bothConnected);
    const computer = sockets.get(computerIdExample)!;
    const signal = { type: approvalWaiting, approvalId,
      conversationId: ActorId.Alice, turnId: aliceTurn };
    const reads = vi.spyOn(fixture.store, 'readStream');

    /** Count only calls that read the requested approval. */
    function isApprovalRead(call: typeof reads.mock.calls[number])
    {
      return call[0] === `approval-${approvalId}`;
    }

    /** Wait until the requested saved state has been observed. */
    function requestedStateWasRead()
    {
      return reads.mock.calls.filter(isApprovalRead).length >= 2;
    }
    computer.send(JSON.stringify(signal));
    await until(requestedStateWasRead, 2000);
    const computerFrames = frames.get(computerIdExample)!;
    const beforeDecision = computerFrames.filter(isSettlement);
    const beforeDecisionCheck = expect(beforeDecision);
    beforeDecisionCheck.toEqual([]);
    const decision = { approvalId, decidedBy: ActorId.Alice, decision: approved };
    await append(`approval-${approvalId}`, 'approval.decided', decision);
    await until(decisionArrived, 5000);
    const settlements = computerFrames.filter(isSettlement);
    const expectedSettlement = { type: approvalSettled, approvalId, state: approved };
    const settlementsCheck = expect(settlements);
    settlementsCheck.toEqual([expectedSettlement]);
    const otherFrames = frames.get(otherComputer)!;
    const otherSettlements = otherFrames.filter(isSettlement);
    const otherSettlementsCheck = expect(otherSettlements);
    otherSettlementsCheck.toEqual([]);
    const head = fixture.store.head.bind(fixture.store);

    /** Intercept position checks without changing the other event-store calls. */
    function readHead(subject?: string, deadline?: number)
    {
      if (subject === `approval-${blockedId}`) {
        blockedReads++;
        return gate.promise;
      }
      return head(subject, deadline);
    }
    const positions = vi.spyOn(fixture.store, 'head');
    positions.mockImplementation(readHead);
    const blockedSignal = { ...signal, approvalId: blockedId };
    computer.send(JSON.stringify(blockedSignal));
    await until(readBlocked, 2000);
    const report = { sequence: 1, previousSequence: 0, conversationId: ActorId.Bob,
      turnId: bobTurn, assistantId: assistantIdExample, type: SharedEvent.MessageDelta,
      messageId: 'reply-bob', text: 'Still working' };
    computer.send(JSON.stringify(report));
    await until(reportAcknowledged, 1000);
    const bob = await chatHistory(fixture.store, 'test', ActorId.Bob);

    /** Pick recorded Computer reports out of the conversation history. */
    function isStoredReport(row: typeof bob[number])
    {
      return row.event.report?.sequence === 1;
    }
    assert.equal(bob.some(isStoredReport), true);
    const completed = { sequence: 2, previousSequence: 1, conversationId: ActorId.Bob,
      turnId: bobTurn, assistantId: assistantIdExample, type: SharedEvent.TurnCompleted };

    /** Identify the acknowledgement of the final Computer report. */
    function isCompletionAck(value: AssistantReply)
    {
      return value.type === SessionFrame.Ack && value.sequence === 2;
    }

    /** Check that Server accepted the final report for this turn. */
    function completionAcknowledged()
    {
      return computerReceived(computerIdExample, isCompletionAck);
    }
    computer.send(JSON.stringify(completed));
    await until(completionAcknowledged, 1000);
    const command = { id: nextBobTurn, conversationId: ActorId.Bob, text: 'Continue' };
    const member = { silo: 'test', memberId: ActorId.Bob };
    await chatCommand(fixture.store, member, command);
    await until(newTurnArrived, 1000);
    assert.equal(blockedReads, 1);
  } finally {
    gate.resolve(0);
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}
it('wakes the right computer through watchBridges while another hold leaves reports and turns free',
  wakesApprovalsThroughWatcher);

/** Keep the Stop instruction ahead of approval delivery even when reads are slow. */
async function stopsBeforeApprovalWake(computerDelay: number, approvalDelay: number,
  retryStop = false)
{
  const setup = await approvalWatcherFixture();
  const { fixture, dbs, stop, sockets, frames, work, append } = setup;
  const approvalId = 'a'.repeat(64);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Count the Computer turn events left behind after revocation. */
  function isTurn(value: AssistantReply)
  {
    return value.type === SessionFrame.Turn;
  }

  /** Confirm that the requested turn reached the correct Computer. */
  function turnArrived()
  {
    const received = frames.get(computerIdExample);
    return received?.some(isTurn) === true;
  }

  /** Identify the instruction that releases the pending approval. */
  function isSettlement(value: AssistantReply)
  {
    return value.type === approvalSettled;
  }

  /** Check that the approval decision was finally sent to the waiting Computer. */
  function settlementArrived()
  {
    const received = frames.get(computerIdExample);
    return received?.some(isSettlement) === true;
  }

  /** Recognise a Stop for the active request. */
  function isStop(value: AssistantReply)
  {
    return value.type === BridgeExample.Stop;
  }

  /** Observe the first Stop before allowing the approval read to continue. */
  function stopArrived()
  {
    const received = frames.get(computerIdExample);
    return received?.some(isStop) === true;
  }
  try {
    await until(turnArrived);
    const read = fixture.store.readStream.bind(fixture.store);
    const reads = vi.spyOn(fixture.store, 'readStream');

    /** Count only calls that read the requested approval. */
    function isApprovalRead(call: typeof reads.mock.calls[number])
    {
      return call[0] === `approval-${approvalId}`;
    }

    /** Observe when the watcher loads the approval under test. */
    function approvalWasRead()
    {
      return reads.mock.calls.filter(isApprovalRead).length >= 2;
    }
    const signal = { type: approvalWaiting, approvalId,
      conversationId: ActorId.Alice, turnId: aliceTurn };
    const computer = sockets.get(computerIdExample)!;
    computer.send(JSON.stringify(signal));
    await until(approvalWasRead);
    const head = fixture.store.head.bind(fixture.store);
    let polls = 0;

    /** Hold the polling loop while the decision and Stop are saved. */
    async function pauseNextPoll(subject?: string, deadline?: number)
    {
      if (subject === undefined) {
        polls++;
        entered.resolve();
        await release.promise;
      }
      return head(subject, deadline);
    }
    const headSpy = vi.spyOn(fixture.store, 'head');
    headSpy.mockImplementation(pauseNextPoll);
    await entered.promise;
    const received = frames.get(computerIdExample)!;
    const beforeStop = received.length;

    /** Track the chat and control reads needed to stop the correct turn. */
    function isStoppedChatOrControl(value: AssistantReply, index: number)
    {
      if (isStop(value) || isSettlement(value)) {
        return true;
      }
      return index >= beforeStop && value['conversationId'] === ActorId.Alice;
    }
    let delayedComputerReads = 0;
    let delayedApprovalRead = false;
    const realNow = performance.now.bind(performance);

    /** Move the test clock beyond the attempt that delivered the first Stop. */
    function afterStopRetryInterval()
    {
      return realNow() + 1000;
    }

    /** Delay the chosen stream to exercise concurrent Stop and approval delivery. */
    async function* delayedRead(subject: string, from?: number, deadline?: number)
    {
      if (subject === computerStream) {
        delayedComputerReads++;
        await delay(computerDelay);
      }
      if (subject === `approval-${approvalId}` && !delayedApprovalRead) {
        delayedApprovalRead = true;
        await delay(approvalDelay);
        if (retryStop) {
          await until(stopArrived, 5000);
          // Cross the sender's retry interval while approval settlement is still held.
          const nowSpy = vi.spyOn(performance, 'now');
          nowSpy.mockImplementation(afterStopRetryInterval);
        }
      }
      yield* read(subject, from, deadline);
    }
    reads.mockImplementation(delayedRead);
    const started = { conversationId: ActorId.Alice, turnId: aliceTurn,
      assistantId: assistantIdExample, computerId: computerIdExample, requesterId: ActorId.Alice,
      task: 'chat_turn', threadId: 'alice-thread', executionMode: Execution.MemoryFree };
    await append(computerStream, SharedEvent.ComputerStarted, started);
    const savedStop = { conversationId: ActorId.Alice, turnId: aliceTurn,
      reason: budgetLimit, stopId: 'saved-budget-stop' };
    await append(aliceChat, 'agent.turn_stop_requested', savedStop);
    release.resolve();
    await until(settlementArrived, 5000);
    const settledAtPoll = polls;

    /** Wait for subsequent polls before checking for repeated history reads. */
    function laterPollsFinished()
    {
      return polls >= settledAtPoll + 2;
    }
    await until(laterPollsFinished, 5000);
    stop.abort();
    await work;
    // Allow delivery retries, but keep the same command and send Stop before the only wake.
    // Check every Stop and settlement, including frames received during startup.
    const commands = received.filter(isStoppedChatOrControl);
    const expectedStop = { type: BridgeExample.Stop, ...savedStop };
    const expectedSettlement = { type: approvalSettled, approvalId, state: cancelled };
    const responseCheck = expect(commands[0]);
    responseCheck.toEqual(expectedStop);
    const stops = commands.filter(isStop);
    if (retryStop) {
      assert.ok(stops.length >= 2);
    }
    for (const command of commands) {
      if (isStop(command)) {
        const commandCheck = expect(command);
        commandCheck.toEqual(expectedStop);
      } else {
        const commandCheck = expect(command);
        commandCheck.toEqual(expectedSettlement);
      }
    }
    const settlements = commands.filter(isSettlement);
    const settlementsCheck = expect(settlements);
    settlementsCheck.toEqual([expectedSettlement]);
    const approvalRows = await history(fixture.store, `approval-${approvalId}`);

    /** Identify the saved event that ended the pending approval. */
    function isCancellation(row: typeof approvalRows[number])
    {
      return row.event.type === approvalCancelled;
    }
    const cancellations = approvalRows.filter(isCancellation);
    assert.equal(cancellations.length, 1);
    assert.ok(delayedComputerReads > 0);
    assert.equal(delayedApprovalRead, true);
  } finally {
    release.resolve();
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}
it.each([[300, 0], [0, 300], [300, 300], [0, 0]])(
  'sends Stop before approval wake with computer delay %i ms and approval delay %i ms',
  stopsBeforeApprovalWake);

/** Repeat the same Stop when the retry interval expires before settlement. */
async function retriesStopBeforeApprovalWake()
{
  await stopsBeforeApprovalWake(300, 300, true);
}
it('retries the same Stop before approval wake when its retry interval passes',
  retriesStopBeforeApprovalWake);
