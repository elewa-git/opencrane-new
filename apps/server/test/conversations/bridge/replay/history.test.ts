/** @file Find pending work without reloading unchanged Computer or conversation history. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { conversations } from '@opencrane/projections/conversations';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { databases, until } from '@opencrane/authz/testing';
import { chatCommand } from '@opencrane/conversations/commands';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { history } from '@opencrane/computers-lifecycle';

import { assistantReply, type AssistantReply } from '../../../support/shared-assistant-messages.ts';
import { readSocketMessage } from '../../../support/sockets/socket-inbox.ts';
import { isConversationQuery, observeFourPasses } from '../../../support/bridge/replay.ts';
import {
  BridgeExample,
} from '../../../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SandboxClient } from '../../../../src/computers/sandbox.ts';
import { watchBridges } from '../../../../src/chat/bridge.ts';
import { recordReport } from '../../../../src/chat/reports/reports.ts';
import {
  ActorId, Execution, AccessRole, AssistantKind, SessionFrame, SharedEvent, WorkStatus,
} from '../../examples.ts';
import {
  nextMessage, aliceTurn, headFailure, credentialFailure, tableFailure, historyFailure,
  freshTurn, computerStream, assistantStream, unclaimedChat, teamTurn, freshChat,
  computerIdExample, assistantIdExample,
} from '../../../support/bridge/recovery/examples.ts';
import { bridgeTokens, replayFixture } from '../../../support/bridge/recovery/computer.ts';

/** Check idle passes stay quiet until a new message is posted. */
async function deliversNewMessagesAfterIdle()
{
  const fixture = await replayFixture([ActorId.Alice]);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-idle'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const claimed = envelope('test', computerStream, SharedEvent.ComputerClaimed, {
    computerId: computerIdExample, assistantId: assistantIdExample, generation: 1, tokenId: 'token:test',
  });
  const claimResult = await fixture.store.append({ event: claimed, expectedSequence: 0 });
  if (claimResult.status !== WorkStatus.Appended)
    throw new Error('Computer fixture failed');
  const ready = envelope('test', computerStream, SharedEvent.ComputerReady, {
    computerId: computerIdExample, assistantId: assistantIdExample, generation: 1, podUid: 'pod',
  });
  await fixture.store.append({ event: ready, expectedSequence: claimResult.sequence });
  const terminal = {
    sequence: 1, previousSequence: 0, conversationId: ActorId.Alice, turnId: aliceTurn,
    assistantId: assistantIdExample, type: SharedEvent.TurnFailed,
  };
  await recordReport(fixture.store, fixture.context, terminal);
  await turnCommand(fixture.store, fixture.context, { ...terminal, status: WorkStatus.Failed });
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  const mode = vi.spyOn(kube, 'mode');
  mode.mockResolvedValue();
  const state = vi.spyOn(kube, 'state');
  const reads = vi.spyOn(fixture.store, 'readStream');
  const heads = vi.spyOn(fixture.store, 'head');
  // Wait for complete main polls; the control watcher also checks positions.

  /** Identify the polling query used to look for pending conversations. */
  function isMainPoll(call: Parameters<typeof fixture.store.head>)
  {
    return call[0] === undefined;
  }

  /** Count passes through the main work search. */
  function mainPollCount()
  {
    const polls = heads.mock.calls.filter(isMainPoll);
    return polls.length;
  }
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);
  try {
    /** Start measuring repeated reads only after the initial load. */
    function initialHistoryWasRead()
    {
      return reads.mock.calls.length >= 2;
    }
    await until(initialHistoryWasRead);
    const initialPasses = mainPollCount();

    /** Wait until the watcher has finished an idle poll. */
    function idlePassFinished()
    {
      return mainPollCount() >= initialPasses + 2;
    }
    await until(idlePassFinished);
    reads.mockClear();
    const idlePasses = mainPollCount();

    /** Observe additional idle passes before comparing the read counts. */
    function moreIdlePassesFinished()
    {
      return mainPollCount() >= idlePasses + 3;
    }
    await until(moreIdlePassesFinished);
    const readsCheck = expect(reads);
    readsCheck.not.toHaveBeenCalled();
    const credentialsCheck = expect(credentials);
    credentialsCheck.not.toHaveBeenCalled();
    const modeCheck = expect(mode);
    modeCheck.not.toHaveBeenCalled();
    const stateCheck = expect(state);
    stateCheck.not.toHaveBeenCalled();
    const command = { id: nextMessage, conversationId: ActorId.Alice, text: 'New work' };
    await chatCommand(fixture.store, { silo: 'test', memberId: ActorId.Alice }, command);

    /** Confirm delivery after the previous work has finished. */
    function receivedNextMessage(message: AssistantReply)
    {
      return message.id === nextMessage;
    }

    /** Confirm delivery of the message posted after the first turn. */
    function nextMessageArrived()
    {
      return fixture.messages.some(receivedNextMessage);
    }
    await until(nextMessageArrived, 1000);
    assert.equal(credentials.mock.calls.length, 1);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('leaves idle chat history unread and picks up a new message on the next poll',
  deliversNewMessagesAfterIdle);

/** Avoid reloading conversation history until the Computer is claimed. */
async function waitsQuietlyForAnUnclaimedComputer()
{
  const fixture = await replayFixture([ActorId.Alice]);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-unclaimed'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const queries = vi.spyOn(db, 'query');
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);

  /** Count queries that look up work for this Computer. */
  function conversationQueryCount()
  {
    return queries.mock.calls.filter(isConversationQuery).length;
  }
  try {
    /** Confirm that the unclaimed Computer triggered exactly one search. */
    function searchedOnce()
    {
      return conversationQueryCount() === 1;
    }
    await until(searchedOnce);
    await delay(800);
    assert.equal(conversationQueryCount(), 1);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('does not keep polling while a waiting message has no computer', waitsQuietlyForAnUnclaimedComputer);

/** Pick up the message when PostgreSQL reaches the saved position. */
async function deliversAfterTableCatchesUp()
{
  const fixture = await replayFixture([ActorId.Alice]);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-table-delay'));
  await runner.initialise(conversations);
  const claimed = envelope('test', computerStream, SharedEvent.ComputerClaimed, {
    computerId: computerIdExample, assistantId: assistantIdExample, generation: 1, tokenId: 'token:test',
  });
  const result = await fixture.store.append({ event: claimed, expectedSequence: 0 });
  if (result.status !== WorkStatus.Appended)
    throw new Error('Computer fixture failed');
  const ready = envelope('test', computerStream, SharedEvent.ComputerReady, {
    computerId: computerIdExample, assistantId: assistantIdExample, generation: 1, podUid: 'pod',
  });
  await fixture.store.append({ event: ready, expectedSequence: result.sequence });
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentialsSpy = vi.spyOn(kube, 'credentials');
  credentialsSpy.mockResolvedValue();
  const queries = vi.spyOn(db, 'query');
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);

  /** Observe another pass after the initial work search. */
  function twoPollsFinished()
  {
    return queries.mock.calls.filter(isConversationQuery).length >= 2;
  }

  /** Select the instruction for the message posted during the check. */
  function isPostedTurn(message: AssistantReply)
  {
    return message.id === aliceTurn;
  }

  /** Wait for a pending message to reach the Computer. */
  function messageReceived()
  {
    return fixture.messages.some(isPostedTurn);
  }
  try {
    await until(twoPollsFinished);
    const messagesCheck = expect(fixture.messages);
    messagesCheck.toEqual([]);
    await runner.run(conversations);
    await until(messageReceived, 1000);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('delivers a message when the conversation table catches up without another event',
  deliversAfterTableCatchesUp);

/** Introduce one failure at a time and keep the posted message unchanged. */
const temporaryFailures = [headFailure, credentialFailure, tableFailure, historyFailure] as const;
type TemporaryFailure = typeof temporaryFailures[number];

/** Resume delivery after an isolated read or credential outage. */
async function deliversAfterTemporaryFailure(failureKind: TemporaryFailure)
{
  const fixture = await replayFixture([ActorId.Alice]);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-retry'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const claim = envelope('test', computerStream, SharedEvent.ComputerClaimed, {
    computerId: computerIdExample, assistantId: assistantIdExample, generation: 1, tokenId: 'token:test',
  });
  const claimed = await fixture.store.append({ event: claim, expectedSequence: 0 });
  if (claimed.status !== WorkStatus.Appended)
    throw new Error('Computer fixture failed');
  const ready = envelope('test', computerStream, SharedEvent.ComputerReady, {
    computerId: computerIdExample, assistantId: assistantIdExample, generation: 1, podUid: 'pod',
  });
  await fixture.store.append({ event: ready, expectedSequence: claimed.sequence });
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  if (failureKind === headFailure) {
    const headSpy = vi.spyOn(fixture.store, 'head');
    headSpy.mockRejectedValueOnce(new Error('Temporary NATS outage'));
  } else if (failureKind === credentialFailure) {
    credentials.mockRejectedValueOnce(new Error('Temporary Pod outage'));
  } else if (failureKind === tableFailure) {
    const querySpy = vi.spyOn(db, 'query');
    querySpy.mockRejectedValueOnce(new Error('Temporary database outage'));
  } else {

    /** Simulate an interrupted read without returning a partial history. */
    function historyUnavailable(): never
    {
      throw new Error('Temporary history read outage');
    }
    const readStreamSpy = vi.spyOn(fixture.store, 'readStream');
    readStreamSpy.mockImplementationOnce(historyUnavailable);
  }
  const logs: string[] = [];

  /** Save the watcher’s diagnostic output for the failure check. */
  function logLine(line: string)
  {
    logs.push(line);
  }
  const loggerOptions = { level: 'error', destination: { write: logLine } };
  const logger = createLogger('bridge-retry', loggerOptions);
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal, logger);
  let failure: Error | undefined;

  /** Keep the watcher failure so a delivery assertion cannot hide it. */
  function recordFailure(error: Error)
  {
    failure = error instanceof Error ? error : new Error('Bridge watcher failed', { cause: error });
  }
  void work.catch(recordFailure);

  /** Identify the message whose delivery was interrupted by an outage. */
  function turnReceived(message: AssistantReply)
  {
    return message.id === aliceTurn;
  }

  /** Stop waiting if the watcher fails before delivering the message. */
  function messageReceivedOrWatcherFailed()
  {
    return failure !== undefined || fixture.messages.some(turnReceived);
  }
  try {
    await until(messageReceivedOrWatcherFailed, 3000);
    assert.equal(failure, undefined);
    assert.equal(fixture.messages.some(turnReceived), true);
    if (failureKind === headFailure) {
      const joinCheck = expect(logs.join(''));
      joinCheck.toContain('Temporary NATS outage');
    } else if (failureKind === tableFailure) {
      const joinCheck = expect(logs.join(''));
      joinCheck.toContain('Temporary database outage');
    } else if (failureKind === credentialFailure) {
      assert.equal(credentials.mock.calls.length, 2);
    }
  } finally {
    stop.abort();
    await work.catch(recordFailure);
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it.each(temporaryFailures)(
  'delivers the next message after one temporary %s failure without another event',
  deliversAfterTemporaryFailure,
);

/** Keep completed chats alongside one conversation that still needs a turn. */
async function finishedChatFixture(count: number)
{
  const names: string[] = [];
  for (let index = 0; index < count; index++) {
    names.push(`old-${index}`);
  }
  names.push('fresh');
  const fixture = await replayFixture(names);
  const computer = { computerId: computerIdExample, assistantId: assistantIdExample, generation: 1 };
  const claimedData = { ...computer, tokenId: 'token:test' };
  const claimed = envelope('test', computerStream, SharedEvent.ComputerClaimed, claimedData);
  const claimCommand = { event: claimed, expectedSequence: 0 };
  const claim = await fixture.store.append(claimCommand);
  if (claim.status !== WorkStatus.Appended)
    throw new Error('Computer fixture failed');
  const readyData = { ...computer, podUid: 'pod' };
  const ready = envelope('test', computerStream, SharedEvent.ComputerReady, readyData);
  const readyCommand = { event: ready, expectedSequence: claim.sequence };
  await fixture.store.append(readyCommand);
  for (let index = 0; index < count; index++) {
    const conversationId = `old-${index}`;
    const report = {
      sequence: index + 1, previousSequence: 0, conversationId,
      turnId: `message-${conversationId}`, assistantId: assistantIdExample, type: SharedEvent.TurnFailed,
    };
    await recordReport(fixture.store, fixture.context, report);
    const closeTurn = { ...report, status: WorkStatus.Failed };
    await turnCommand(fixture.store, fixture.context, closeTurn);
  }
  return fixture;
}

/** Identify the new request among the completed conversations. */
function isFreshTurn(message: AssistantReply)
{
  return message.type === SessionFrame.Turn && message.id === freshTurn;
}

/** Offer the pending turn again when a Computer slot becomes available. */
async function retriesIgnoredTurn()
{
  const fixture = await finishedChatFixture(0);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-retry'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);

  /** Confirm that the requested turn reached the correct Computer. */
  function turnArrived()
  {
    return fixture.messages.some(isFreshTurn);
  }

  /** Observe the next delivery on the same connection. */
  function secondDeliveryArrived()
  {
    return fixture.messages.filter(isFreshTurn).length >= 2;
  }

  /** Identify an acknowledgement by message type and reported sequence. */
  function isAcknowledgement(message: AssistantReply)
  {
    return message.type === SessionFrame.Ack && message['token'] !== undefined;
  }

  /** Recognise a successful start that allows the Computer to proceed. */
  function admitted()
  {
    return fixture.messages.some(isAcknowledgement);
  }
  try {
    await until(turnArrived, 10_000);
    const peer = [...fixture.wss.clients][0]!;
    // Ignore the first delivery, just as a computer does while its private slots are full.
    await until(secondDeliveryArrived, 5000);
    const responseCheck = expect([...fixture.wss.clients]);
    responseCheck.toEqual([peer]);
    assert.equal(credentials.mock.calls.length, 1);
    const report = {
      sequence: 1, previousSequence: 0, conversationId: 'fresh', turnId: freshTurn,
      assistantId: assistantIdExample, type: SharedEvent.TurnStarted, threadId: 'thread-fresh',
    };
    peer.send(JSON.stringify(report));
    await until(admitted, 10_000);
    const lifecycle = await history(fixture.store, computerStream);

    /** Identify the report that confirms execution has started. */
    function isStarted(row: typeof lifecycle[number])
    {
      return row.event.type === SharedEvent.ComputerStarted;
    }
    assert.equal(lifecycle.filter(isStarted).length, 1);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('resends an ignored turn on the same connection so it can start when a slot frees',
  retriesIgnoredTurn);

/** Stop polling a turn that the Computer has already accepted. */
async function avoidsRepeatedPendingReads()
{
  const fixture = await finishedChatFixture(30);
  const report = {
    sequence: 31, previousSequence: 0, conversationId: 'fresh', turnId: freshTurn,
    assistantId: assistantIdExample, type: SharedEvent.TurnStarted, threadId: 'thread-fresh',
  };
  await recordReport(fixture.store, fixture.context, report);
  const start = { ...report, status: WorkStatus.Started };
  await turnCommand(fixture.store, fixture.context, start);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-pending'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  const currentPass = observeFourPasses(db, stop, 'Three passes after connection opening finished');
  const reads: { pass: number; subject: string }[] = [];
  const read = fixture.store.readStream.bind(fixture.store);

  /** Track the histories requested on the current poll. */
  async function* countRead(...args: Parameters<typeof fixture.store.readStream>)
  {
    const observation = { pass: currentPass(), subject: args[0] };
    reads.push(observation);
    yield* read(...args);
  }
  const reading = vi.spyOn(fixture.store, 'readStream');
  reading.mockImplementation(countRead);
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);
  try {
    await work;
    for (let checkedPass = 2; checkedPass <= 4; checkedPass++) {

      /** Count only reads of the assigned Computer stream. */
      function isComputerRead(read: typeof reads[number])
      {
        return read.pass === checkedPass && read.subject === computerStream;
      }

      /** Keep the assistant’s own history separate from the conversation. */
      function isAssistantRead(read: typeof reads[number])
      {
        return read.pass === checkedPass && read.subject === assistantStream;
      }
      assert.ok(reads.filter(isComputerRead).length <= 1);
      assert.ok(reads.filter(isAssistantRead).length <= 1);
    }

    /** Detect unnecessary work on an already completed conversation. */
    function isRepeatedFinishedChatRead(read: typeof reads[number])
    {
      return read.pass > 1 && read.subject.startsWith('conversation-old-');
    }
    const filterCheck = expect(reads.filter(isRepeatedFinishedChatRead));
    filterCheck.toEqual([]);
    assert.equal(fixture.messages.filter(isFreshTurn).length, 1);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('keeps 30 finished chats unread after the turn is accepted',
  avoidsRepeatedPendingReads, 120_000);

/** Send team and private turns to the right Computers and reuse unchanged history. */
async function routesAndCachesAssistants()
{
  const fixture = await finishedChatFixture(0);
  const joined = envelope('test', 'member-alice', SharedEvent.MemberJoined, {
    memberId: ActorId.Alice, email: 'alice@example.test', displayName: 'Alice',
    role: AccessRole.Member, invitationId: 'invite-alice',
  });
  await fixture.seed([joined]);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  for (const assistantId of [AssistantKind.Team, 'unclaimed']) {
    const assistantData = { assistantId, ownerId: ActorId.Alice, kind: AssistantKind.Team };
    const created = envelope('test', `assistant-${assistantId}`, SharedEvent.AssistantCreated,
      assistantData);
    const creation = { expectedSequence: 0, event: created };
    await fixture.store.append(creation);

    const member = { silo: 'test', memberId: ActorId.Alice };
    const create = { id: `create-${assistantId}`, conversationId: assistantId, assistantId };
    await chatCommand(fixture.store, member, create);
    if (assistantId === AssistantKind.Team) {
      const message = { id: teamTurn, conversationId: assistantId, text: 'Private work' };
      await chatCommand(fixture.store, member, message);
      const computer = { computerId: 'team-computer', assistantId, generation: 1 };
      const claimData = { ...computer, tokenId: 'token:team' };
      const claim = envelope('test', 'computer-team', SharedEvent.ComputerClaimed, claimData);
      const claimCommand = { expectedSequence: 0, event: claim };
      const claimed = await fixture.store.append(claimCommand);
      if (claimed.status !== WorkStatus.Appended)
        throw new Error('Team computer fixture failed');
      const readyData = { ...computer, podUid: 'team-pod' };
      const ready = envelope('test', 'computer-team', SharedEvent.ComputerReady, readyData);
      const readyCommand = { expectedSequence: claimed.sequence, event: ready };
      await fixture.store.append(readyCommand);
    }
  }
  const deliveries: { path: string | undefined; message: AssistantReply }[] = [];

  /** Capture the Computer side of the new bridge connection. */
  function receiveConnection(socket: import('ws').WebSocket,
    request: import('node:http').IncomingMessage)
  {

    /** Record the validated instruction delivered to this socket. */
    function receive(raw: Buffer)
    {
      const message = readSocketMessage(raw, assistantReply);
      const delivery = { path: request.url, message };
      deliveries.push(delivery);
    }
    socket.on('message', receive);
  }
  fixture.wss.on('connection', receiveConnection);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-assistants'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  const currentPass = observeFourPasses(db, stop, 'Four passes completed');
  const reads: { pass: number; subject: string }[] = [];
  const read = fixture.store.readStream.bind(fixture.store);

  /** Track the histories requested on the current poll. */
  async function* countRead(...args: Parameters<typeof fixture.store.readStream>)
  {
    reads.push({ pass: currentPass(), subject: args[0] });
    yield* read(...args);
  }
  const reading = vi.spyOn(fixture.store, 'readStream');
  reading.mockImplementation(countRead);
  const options = { silo: 'test', store: fixture.store, db };
  try {
    await watchBridges(options, tokens, kube, fixture.url, stop.signal);
    for (const assistantId of [assistantIdExample, AssistantKind.Team, 'unclaimed']) {

      /** Detect a second read of an assistant whose history did not change. */
      function isRepeatedAssistantRead(read: typeof reads[number])
      {
        return read.pass > 1 && (read.subject === `computer-${assistantId}` ||
          read.subject === `assistant-${assistantId}`);
      }
      const filterCheck = expect(reads.filter(isRepeatedAssistantRead));
      filterCheck.toEqual([]);
      for (let checkedPass = 2; checkedPass <= 4; checkedPass++) {

        /** Distinguish conversation reads from Computer and access checks. */
        function isChatRead(read: typeof reads[number])
        {
          return read.pass === checkedPass && read.subject === unclaimedChat;
        }
        const filterCheck = expect(reads.filter(isChatRead));
        filterCheck.toEqual([]);
      }
    }

    /** Keep messages bound to the private assistant separate from team work. */
    function isPersonalDelivery(delivery: typeof deliveries[number])
    {
      return isFreshTurn(delivery.message);
    }

    /** Select only messages sent to the team Computer. */
    function isTeamDelivery(delivery: typeof deliveries[number])
    {
      return delivery.message.id === teamTurn;
    }
    const personal = deliveries.filter(isPersonalDelivery);
    const team = deliveries.filter(isTeamDelivery);
    assert.ok(personal.length > 0);
    assert.ok(team.length > 0);
    const personalTurn = { assistantId: assistantIdExample, executionMode: Execution.MemoryFree };
    for (const delivery of personal) {
      const pathCheck = expect(delivery.path);
      pathCheck.toContain('/pods/computer:8081/');
      const messageCheck = expect(delivery.message);
      messageCheck.toMatchObject(personalTurn);
    }
    const privateTurn = { assistantId: AssistantKind.Team, executionMode: Execution.Restricted,
      attachments: [] };
    for (const delivery of team) {
      const pathCheck = expect(delivery.path);
      pathCheck.toContain('/pods/team-computer:8081/');
      const messageCheck = expect(delivery.message);
      messageCheck.toMatchObject(privateTurn);
    }
  } finally {
    stop.abort();
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('routes personal and private team turns to their own computers and reuses unchanged histories',
  routesAndCachesAssistants, 120_000);

/** Withhold new work until the assistant history can be read in full. */
async function waitsSafelyForAssistantHistory(source: string, waiting: boolean)
{
  const fixture = await finishedChatFixture(0);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  if (!waiting) {
    const terminal = {
      sequence: 1, previousSequence: 0, conversationId: 'fresh', turnId: freshTurn,
      assistantId: assistantIdExample, type: SharedEvent.TurnFailed,
    };
    await recordReport(fixture.store, fixture.context, terminal);
    const closeTurn = { ...terminal, status: WorkStatus.Failed };
    await turnCommand(fixture.store, fixture.context, closeTurn);
  }
  const db = pgDb(dbs.queue);
  const lines: string[] = [];

  /** Keep the public log output available for a privacy check. */
  function write(line: string)
  {
    lines.push(line);
  }
  const loggerOptions = { level: 'error', destination: { write } };
  const logger = createLogger('bridge-kind', loggerOptions);
  const runner = new ProjectionRunner(db, fixture.store, logger);
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  const read = fixture.store.readStream.bind(fixture.store);

  /** Simulate a temporary loss of the history needed for delivery. */
  async function* failHistoryRead(...args: Parameters<typeof fixture.store.readStream>)
  {
    if (args[0] === `${source}-assistant`)
      throw new Error('History unavailable');
    yield* read(...args);
  }
  const reading = vi.spyOn(fixture.store, 'readStream');
  reading.mockImplementation(failHistoryRead);
  const heads = vi.spyOn(fixture.store, 'head');
  const queries = vi.spyOn(db, 'query');

  /** Count reads of the installation’s most recent event position. */
  function isGlobalHead(call: typeof heads.mock.calls[number])
  {
    return call[0] === undefined;
  }

  /** Let the watcher complete enough polls to detect repeated work. */
  function enoughPolls()
  {
    return heads.mock.calls.filter(isGlobalHead).length >= 6;
  }
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal, logger);
  try {
    await until(enoughPolls);
    const passCount = queries.mock.calls.filter(isConversationQuery).length;
    if (waiting) {
      assert.ok(passCount >= 4);
    } else {
      assert.equal(passCount, 1);
    }
    assert.equal(lines.length, 1);
    const responseCheck = expect(lines[0]);
    responseCheck.toContain('Assistant');
    const credentialsCheck = expect(credentials);
    credentialsCheck.not.toHaveBeenCalled();
    const filterCheck = expect(fixture.messages.filter(isFreshTurn));
    filterCheck.toEqual([]);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

const unavailableHistories = [
  [assistantIdExample, false], [assistantIdExample, true], [computerIdExample, false],
    [computerIdExample, true],
] as const;

it.each(unavailableHistories)(
  'logs unreadable %s history once and polls only for a waiting message (%s)',
  waitsSafelyForAssistantHistory);

/** Refresh the Computer history when the first read misses the final report. */
async function checksRecentTurnClose()
{
  const fixture = await finishedChatFixture(0);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const terminal = {
    sequence: 1, previousSequence: 0, conversationId: 'fresh', turnId: freshTurn,
    assistantId: assistantIdExample, type: SharedEvent.TurnFailed,
  };
  await recordReport(fixture.store, fixture.context, terminal);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-recent-close'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  let injected = false;
  let closing = false;
  const laterReads: string[] = [];
  const read = fixture.store.readStream.bind(fixture.store);

  /** Close the conversation before the admission reader fetches its messages. */
  async function* closeBeforeChatRead(...args: Parameters<typeof fixture.store.readStream>)
  {
    if (injected && !closing)
      laterReads.push(args[0]);
    if (args[0] === freshChat && !injected) {
      injected = true;
      closing = true;
      // Finish the report after the computer snapshot but before the bridge reads the chat.
      const closeTurn = { ...terminal, status: WorkStatus.Failed };
      await turnCommand(fixture.store, fixture.context, closeTurn);
      closing = false;
    }
    yield* read(...args);
  }
  const reading = vi.spyOn(fixture.store, 'readStream');
  reading.mockImplementation(closeBeforeChatRead);
  const heads = vi.spyOn(fixture.store, 'head');

  /** Count reads of the installation’s most recent event position. */
  function isGlobalHead(call: typeof heads.mock.calls[number])
  {
    return call[0] === undefined;
  }

  /** Let the watcher complete enough polls to detect repeated work. */
  function enoughPolls()
  {
    return heads.mock.calls.filter(isGlobalHead).length >= 6;
  }

  /** Distinguish conversation reads from Computer and access checks. */
  function isChatRead(subject: string)
  {
    return subject === freshChat;
  }
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);
  try {
    await until(enoughPolls);
    assert.equal(injected, true);
    const filterCheck = expect(laterReads.filter(isChatRead));
    filterCheck.toEqual([]);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('refreshes a missing turn close before trying to close an already finished turn again',
  checksRecentTurnClose);

/** Deliver a fresh request without rereading closed conversations. */
async function sendsPromptlyWithFinishedChats()
{
  const fixture = await finishedChatFixture(90);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-many-chats'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  const options = { silo: 'test', store: fixture.store, db };
  const heads = vi.spyOn(fixture.store, 'head');
  const savedRead = fixture.store.readStream.bind(fixture.store);
  const finishedOldHistories = new Set<string>();

  /** Record each completed read so tests can distinguish a partial pass. */
  async function* trackFinishedHistory(...args: Parameters<typeof fixture.store.readStream>)
  {
    yield* savedRead(...args);
    const subject = args[0];
    if (subject.startsWith('participation-old-'))
      finishedOldHistories.add(subject);
  }
  const reads = vi.spyOn(fixture.store, 'readStream');
  reads.mockImplementation(trackFinishedHistory);
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);

  /** Wait for the new request after all completed histories have been loaded. */
  function freshTurnArrived()
  {
    return fixture.messages.some(isFreshTurn);
  }

  /** Recognise the request waiting behind the current turn. */
  function isNextTurn(message: AssistantReply)
  {
    return message.id === nextMessage;
  }

  /** Wait for a later turn without requiring a new connection. */
  function nextTurnArrived()
  {
    return fixture.messages.some(isNextTurn);
  }

  /** Count reads of the installation’s most recent event position. */
  function isGlobalHead(call: typeof heads.mock.calls[number])
  {
    return call[0] === undefined;
  }
  try {
    await until(freshTurnArrived, 60_000);
    const terminal = {
      sequence: 91, previousSequence: 0, conversationId: 'fresh', turnId: freshTurn,
      assistantId: assistantIdExample, type: SharedEvent.TurnFailed,
    };
    await recordReport(fixture.store, fixture.context, terminal);
    const closeTurn = { ...terminal, status: WorkStatus.Failed };
    await turnCommand(fixture.store, fixture.context, closeTurn);
    await runner.run(conversations);

    /** Wait until the watcher has observed every completed conversation. */
    function allOldHistoriesFinished()
    {
      return finishedOldHistories.size === 90;
    }
    // Let the first pass finish before checking whether later passes reread old chats.
    await until(allOldHistoriesFinished, 60_000);
    const previousPolls = heads.mock.calls.filter(isGlobalHead).length;

    /** Wait until the watcher has observed the final turn state. */
    function finishedTurnProcessed()
    {
      return heads.mock.calls.filter(isGlobalHead).length >= previousPolls + 3;
    }
    await until(finishedTurnProcessed, 60_000);
    const command = { id: nextMessage, conversationId: 'fresh', text: 'New work' };
    reads.mockClear();
    const member = { silo: 'test', memberId: 'fresh' };
    await chatCommand(fixture.store, member, command);
    await until(nextTurnArrived, 60_000);

    /** Identify a read of a conversation whose last turn already ended. */
    function isFinishedChatRead(call: typeof reads.mock.calls[number])
    {
      return call[0].startsWith('conversation-old-');
    }

    /** Count only reads of the assigned Computer stream. */
    function isComputerRead(call: typeof reads.mock.calls[number])
    {
      return call[0] === computerStream;
    }
    const filterCheck = expect(reads.mock.calls.filter(isFinishedChatRead));
    filterCheck.toEqual([]);
    assert.ok(reads.mock.calls.filter(isComputerRead).length <= 1);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('sends a posted turn without rereading 90 finished chats',
  sendsPromptlyWithFinishedChats, 180_000);

/** Keep Stop available while an accepted turn is waiting to reconnect. */
async function stopsAndReconnectsAcceptedTurn()
{
  const fixture = await finishedChatFixture(0);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-accepted'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue();
  const reads = vi.spyOn(fixture.store, 'readStream');
  const queries = vi.spyOn(db, 'query');
  let acceptedDeliveries = 0;

  /** Measure how many times the watcher looked for additional work. */
  function passCount()
  {
    return queries.mock.calls.filter(isConversationQuery).length;
  }

  /** Wait until the requested number of watcher polls has completed. */
  async function waitForPasses()
  {
    const count = passCount();

    /** Allow the watcher to look for work three times. */
    function threePassesStarted()
    {
      return passCount() >= count + 3;
    }
    await until(threePassesStarted);
  }

  /** Confirm that the requested turn reached the correct Computer. */
  function turnArrived()
  {
    return fixture.messages.some(isFreshTurn);
  }

  /** Identify an acknowledgement by message type and reported sequence. */
  function isAcknowledgement(message: AssistantReply)
  {
    return message.type === SessionFrame.Ack && message['token'] !== undefined;
  }

  /** Recognise a successful start that allows the Computer to proceed. */
  function admitted()
  {
    return fixture.messages.some(isAcknowledgement);
  }

  /** Recognise a Stop for the active request. */
  function isStop(message: AssistantReply)
  {
    return message.type === BridgeExample.Stop && message['turnId'] === freshTurn;
  }

  /** Observe the first Stop before allowing the approval read to continue. */
  function stopArrived()
  {
    return fixture.messages.some(isStop);
  }

  /** Wait for the accepted turn to be offered to the reconnected Computer. */
  function resentAfterReconnect()
  {
    return fixture.messages.filter(isFreshTurn).length > acceptedDeliveries;
  }

  /** Observe when the watcher first reads the new conversation. */
  function readFreshChat(call: typeof reads.mock.calls[number])
  {
    return call[0] === freshChat;
  }
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, fixture.url, stop.signal);
  try {
    await until(turnArrived);
    const peer = [...fixture.wss.clients][0]!;
    const report = {
      sequence: 1, previousSequence: 0, conversationId: 'fresh', turnId: freshTurn,
      assistantId: assistantIdExample, type: SharedEvent.TurnStarted, threadId: 'thread-fresh',
    };
    peer.send(JSON.stringify(report));
    await until(admitted);
    await waitForPasses();
    acceptedDeliveries = fixture.messages.filter(isFreshTurn).length;
    reads.mockClear();
    await waitForPasses();
    const filterCheck = expect(reads.mock.calls.filter(readFreshChat));
    filterCheck.toEqual([]);
    assert.equal(fixture.messages.filter(isFreshTurn).length, acceptedDeliveries);
    const request = { id: 'stop-fresh', conversationId: 'fresh', stopTurnId: freshTurn };
    const member = { silo: 'test', memberId: 'fresh' };
    await chatCommand(fixture.store, member, request);
    await until(stopArrived);
    peer.terminate();
    await until(resentAfterReconnect);
    await waitForPasses();
    assert.equal(fixture.messages.filter(isFreshTurn).length, acceptedDeliveries + 1);
    assert.equal(fixture.messages.filter(isStop).length, 2);
  } finally {
    stop.abort();
    await work;
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}

it('leaves an accepted turn unread, still sends Stop, and resends after reconnecting',
  stopsAndReconnectsAcceptedTurn);
