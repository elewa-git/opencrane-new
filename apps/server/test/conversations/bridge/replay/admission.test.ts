/** @file Recover the original provider choice and refuse starts after access or budget changes. */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { expect, it, vi } from 'vitest';

import { BudgetActor } from '@opencrane/models/budget-actor';
import { envelope } from '@opencrane/event-store/model-event';
import { turnTokenAudience } from '@opencrane/auth/tokens';
import { countReads, expectNoWholeReads } from '@opencrane/event-store/testing';
import { until } from '@opencrane/authz/testing';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { history } from '@opencrane/computers-lifecycle';

import { type AssistantReply } from '../../../support/shared-assistant-messages.ts';
import { socketClose } from '../../../support/sockets/socket-close.ts';
import { selectedThread } from '../../../support/bridge/replay.ts';
import type { ReplayedReport, SelectedThread } from '../../../support/bridge/replay.types.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import { computerChannel } from '../../../../../computer/test/support/bridge/channel.ts';
import { reportPosition } from '../../../../src/chat/reports/reports.ts';
import {
  ActorId, Execution, AssistantKind, SessionFrame, SharedEvent, WorkStatus, MessageField,
  BridgeCommand,
} from '../../examples.ts';
import {
  alreadyUsed, aliceChat, bobTurn, aliceTurn, computerStream, computerIdExample,
  noFailure, providerModel, assistantIdExample, active, paused, pauseMessage,
  beforeChange, afterSave, duringAppend, duringContext, duringToken, currentTurn,
  afterChange, payingGroup, decisionRecorded, deny, budgetExhausted, budgetReserved,
  dailyCeilingCents, ceilingCents, assistantBinding,
} from '../../../support/bridge/recovery/examples.ts';
import { bridgeTokens, replayFixture } from '../../../support/bridge/recovery/computer.ts';

type ComputerDriver = Parameters<typeof computerChannel>[0];
type ComputerRequest = Parameters<ComputerDriver['rpc']>;

/** Bind the new credential to the original provider model after reconnect. */
async function reissuesSavedProviderModel()
{
  const fixture = await replayFixture([ActorId.Alice]);
  let link: Awaited<ReturnType<typeof fixture.connect>> | undefined;
  try {
    const tokens = await bridgeTokens(fixture);
    const computer = { assistantId: assistantIdExample, computerId: computerIdExample, generation: 1 };
    const claimed = { ...computer, tokenId: 'token:test' };
    const ready = { ...computer, podUid: 'pod' };
    const claimEvent = envelope('test', computerStream, SharedEvent.ComputerClaimed, claimed);
    const readyEvent = envelope('test', computerStream, SharedEvent.ComputerReady, ready);
    const choice = { providerId: 'primary', bindingSequence: 42, model: providerModel };
    const started = {
      assistantId: assistantIdExample, computerId: computerIdExample, conversationId: ActorId.Alice,
      turnId: aliceTurn, threadId: 'thread-alice', requesterId: ActorId.Alice,
      task: 'chat_turn', payingGroupId: 'personal-default', ...choice,
    };
    const startEvent = {
      ...envelope('test', computerStream, SharedEvent.ComputerStarted, started),
      source: 'opencrane-server',
    };
    await fixture.seed([claimEvent, readyEvent, startEvent]);
    const report = {
      sequence: 1, previousSequence: 0, conversationId: ActorId.Alice, turnId: aliceTurn,
      assistantId: assistantIdExample, type: SharedEvent.TurnStarted, threadId: 'thread-alice',
    };
    const acknowledgement = z.object({
      type: z.literal(SessionFrame.Ack), sequence: z.literal(1), token: z.string(),
        model: z.literal(providerModel),
    });

    /** Recognise the acknowledgement for the current report sequence. */
    function hasAcknowledgement(message: AssistantReply)
    {
      return acknowledgement.safeParse(message).success;
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      link = await fixture.connect(tokens);
      fixture.messages.length = 0;
      link.peer.send(JSON.stringify(report));
      await until(reportFinished, 2000);

      /** Recognise a report that ends the current turn. */
      function reportFinished()
      {
        if (link && link.socket.readyState === link.socket.CLOSED) {
          return true;
        }
        return fixture.messages.some(hasAcknowledgement);
      }
      assert.equal(link.socket.readyState, link.socket.OPEN);
      const message = fixture.messages.find(hasAcknowledgement);
      const ack = acknowledgement.parse(message);
      const checked = await tokens.verify(ack.token, turnTokenAudience);
      const expectedClaims = {
        ...choice, task: 'chat_turn', turn: aliceTurn, thread: 'thread-alice',
      };
      const checkedCheck = expect(checked);
      checkedCheck.toMatchObject(expectedClaims);
      link.socket.terminate();
      await link.settled();
      link = undefined;
      if (attempt === 0) {
        const moved = {
          providerId: 'secondary', revision: 3, changedBy: ActorId.Alice,
          previousBindingSequence: 42, expectedProviderSequence: 42,
          kind: assistantBinding, dependantId: assistantIdExample, task: 'chat_turn',
          state: active, model: 'gpt-6.1-sol',
        };
        const movedEvent = envelope('test', 'provider-secondary', 'provider.model_binding_set', moved);
        await fixture.seed([movedEvent]);
      }
    }
    const rows = await history(fixture.store, computerStream);

    /** Recognise the request to start this specific turn. */
    function isStart(row: typeof rows[number])
    {
      return row.event.type === SharedEvent.ComputerStarted;
    }
    const starts = rows.filter(isStart);
    assert.equal(starts.length, 2);
    for (const row of starts) {
      const dataCheck = expect(row.event.data);
      dataCheck.toMatchObject(choice);
    }
  } finally {
    link?.socket.terminate();
    await link?.settled();
    await fixture.close();
  }
}
it('returns the saved provider model in a bridge token after reconnect and a binding change',
  reissuesSavedProviderModel);

/** Verify the original model at start and renewal after pausing the Computer. */
async function deliversSavedModelToComputer(mode: typeof Execution.MemoryFree | typeof Execution.Restricted)
{
  const kind = mode === Execution.Restricted ? AssistantKind.Team : AssistantKind.Personal;
  const fixture = await replayFixture([ActorId.Alice], kind);
  const requests: SelectedThread[] = [];
  const grants: string[] = [];
  const privateClosed = Promise.withResolvers<void>();

  /** Simulate an isolated Computer request without contacting a model. */
  function rpc(method: ComputerRequest[0], params: ComputerRequest[1])
  {
    if (method === BridgeCommand.TurnStart) {
      requests.push(selectedThread.parse(params));
    }
    return Promise.resolve({ thread: { id: 'thread-alice', ephemeral: true, path: null } });
  }

  /** Return the credential granted to this installation. */
  function credential()
  {
    return { value: 'computer-pass', expiresAt: Date.now() + 60_000 };
  }

  /** Grant the temporary right to use the private Computer channel. */
  function grant(_thread: string, _conversation: string, token: string)
  {
    if (token) {
      grants.push(token);
    }
    return Promise.resolve();
  }

  /** Stop the private session and expose when the credential has been withdrawn. */
  function closePrivate()
  {
    privateClosed.resolve();
  }

  /** Track access granted to the private Computer channel. */
  function privateSession()
  {
    return Promise.resolve({ rpc, close: closePrivate, closed: privateClosed.promise });
  }
  const driver = {
    rpc, credential, grant, privateSession, journal: `${fixture.directory}/model-reports`,
  };
  const { channel, listen, server } = computerChannel(driver);
  let link: Awaited<ReturnType<typeof connectBridge>> | undefined;
  try {
    const tokens = await bridgeTokens(fixture);
    const computer = { assistantId: assistantIdExample, computerId: computerIdExample, generation: 1 };
    const claimed = { ...computer, tokenId: 'token:test' };
    const ready = { ...computer, podUid: 'pod' };
    const started = {
      assistantId: assistantIdExample, computerId: computerIdExample, conversationId: ActorId.Alice,
      turnId: aliceTurn, threadId: 'thread-alice', requesterId: ActorId.Alice,
      task: 'chat_turn', payingGroupId: 'personal-default', executionMode: mode,
      providerId: 'primary', bindingSequence: 42, model: providerModel,
    };
    await fixture.seed([
      envelope('test', computerStream, SharedEvent.ComputerClaimed, claimed),
      envelope('test', computerStream, SharedEvent.ComputerReady, ready),
      envelope('test', computerStream, SharedEvent.ComputerStarted, started),
    ]);
    const address = await listen();
    const connection = {
      ...fixture.context, bearer: 'computer-pass',
      url: `ws://127.0.0.1:${address.port}/bridge`,
    };
    const options = { silo: 'test', store: fixture.store };
    link = await connectBridge(options, connection, tokens);
    const turn = {
      type: SessionFrame.Turn, id: aliceTurn, conversationId: ActorId.Alice, assistantId: assistantIdExample,
      text: 'Hello', token: 'delivery-pass', expiresAt: Date.now() + 60_000,
      executionMode: mode,
    };
    link.socket.send(JSON.stringify(turn));

    /** Check whether the private Computer has begun its turn. */
    function hasExecuted()
    {
      return requests.length === 1;
    }
    await until(hasExecuted, 2000);
    const responseCheck = expect(requests[0]);
    responseCheck.toMatchObject({ model: providerModel, threadId: 'thread-alice' });
    const claims = await tokens.verify(grants[0]!, turnTokenAudience);
    const claimsCheck = expect(claims);
    claimsCheck.toMatchObject({
      model: providerModel, providerId: 'primary', bindingSequence: 42,
    });
    const moved = {
      providerId: 'secondary', revision: 3, changedBy: ActorId.Alice,
      previousBindingSequence: 42, expectedProviderSequence: 42,
      kind: assistantBinding, dependantId: assistantIdExample, task: 'chat_turn',
      state: paused, model: 'gpt-6.1-sol', reason: pauseMessage,
    };
    await fixture.seed([
      envelope('test', 'provider-secondary', 'provider.model_binding_set', moved),
    ]);
    await channel.renew('thread-alice');
    const renewed = await tokens.verify(grants[1]!, turnTokenAudience);
    const renewedCheck = expect(renewed);
    renewedCheck.toMatchObject({
      model: providerModel, providerId: 'primary', bindingSequence: 42,
    });
    assert.equal(requests.length, 1);
  } finally {
    channel.notification({ method: 'turn/completed', params: {
      threadId: 'thread-alice', turn: { status: WorkStatus.Completed },
    } });
    link?.socket.terminate();
    await link?.settled();
    await channel.close();
    server.close();
    await fixture.close();
  }
}
it.each([Execution.MemoryFree, Execution.Restricted] as const)(
  'delivers the saved model to a %s computer and keeps it when renewing after a pause',
  deliversSavedModelToComputer);

/** Exercise a closed conversation and a participant who has lost access to it. */
const closingSubjects = [aliceChat, 'participation-alice'] as const;

/** Interrupt each point where a revoked start might otherwise receive credentials. */
const closeTimings = [beforeChange, afterSave, duringAppend, duringContext, duringToken] as const;

type ReplayFixture = Awaited<ReturnType<typeof replayFixture>>;
type ClosingSubject = typeof closingSubjects[number];
type CloseCase = { subject: ClosingSubject; timing: typeof closeTimings[number] };

const closeCases: CloseCase[] = [];
for (const subject of closingSubjects) {
  for (const timing of closeTimings) {
    closeCases.push({ subject, timing });
  }
}

/** Prepare a valid start and the change that removes access while it is being checked. */
async function prepareCloseRace(fixture: ReplayFixture, test: CloseCase)
{
  const computer = { assistantId: assistantIdExample, computerId: computerIdExample, generation: 1 };
  await fixture.seed([
    envelope('test', computerStream, SharedEvent.ComputerClaimed, {
      ...computer, tokenId: 'token:test',
    }),
    envelope('test', computerStream, SharedEvent.ComputerReady, computer),
  ]);
  await fixture.seed([envelope('test', aliceChat, SharedEvent.TurnCompleted, {
    conversationId: ActorId.Alice, turnId: aliceTurn,
  })]);
  const member = { silo: 'test', memberId: ActorId.Alice };
  const message = { id: currentTurn, conversationId: ActorId.Alice, text: 'Continue' };
  await chatCommand(fixture.store, member, message);
  const start = { sequence: 1, previousSequence: 0, conversationId: ActorId.Alice,
    turnId: currentTurn, assistantId: assistantIdExample, type: SharedEvent.TurnStarted,
    threadId: 'thread-alice' };

  /** Withdraw access by ending the conversation or the relevant membership. */
  async function closeConversation()
  {
    const data = { conversationId: ActorId.Alice, closedBy: ActorId.Alice };
    await fixture.seed([envelope('test', test.subject, 'conversation.closed', data)]);
  }
  if (test.timing === afterSave || test.timing === duringContext || test.timing === duringToken) {
    const saved = { assistantId: assistantIdExample, computerId: computerIdExample,
      conversationId: ActorId.Alice, turnId: currentTurn,
      threadId: 'thread-alice', requesterId: ActorId.Alice, task: 'chat_turn',
      executionMode: test.timing === duringToken ? Execution.MemoryFree : Execution.Restricted,
      payingGroupId: 'personal-default' };
    const hash = createHash('sha256');
    hash.update('computer:current-alice:computer.turn_started');
    const id = hash.digest('hex');
    const event = envelope('test', computerStream, SharedEvent.ComputerStarted, saved, id);
    event.principal = { kind: MessageField.System, id: 'turn-lifecycle' };
    await fixture.seed([event]);
  }
  if (test.timing === beforeChange || test.timing === afterSave)
    await closeConversation();
  return { start, closeConversation };
}

/** Schedule the loss of access at one exact stage of admission. */
async function injectCloseRace(fixture: ReplayFixture, test: CloseCase,
  tokens: Awaited<ReturnType<typeof bridgeTokens>>,
  prepared: Awaited<ReturnType<typeof prepareCloseRace>>)
{
  const { start, closeConversation } = prepared;
  const append = fixture.store.append.bind(fixture.store);

  /** Remove access just after the Computer start has been saved. */
  async function closeAfterAppend(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    const turnId = z.string();
    const data = z.object({ turnId: turnId.optional() });
    const candidate = z.object({ type: z.string(), data });
    const event = candidate.parse(command.event);
    if (event.type === SharedEvent.ComputerStarted && event.data.turnId === currentTurn) {
      await closeConversation();
    }
    return result;
  }
  if (test.timing === duringAppend) {
    const appends = vi.spyOn(fixture.store, 'append');
    appends.mockImplementation(closeAfterAppend);
  }
  const read = fixture.store.readStream.bind(fixture.store);

  /** Close the chat during the history read to exercise the final permission check. */
  async function* closeDuringHistory(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] === aliceChat && args[1] === 1) {
      await closeConversation();
    }
  }
  if (test.timing === duringContext) {
    await readChatFacts(fixture.store, 'test', ActorId.Alice, start.turnId);
    const reads = vi.spyOn(fixture.store, 'readStream');
    reads.mockImplementation(closeDuringHistory);
  }
  const issue = tokens.turn.bind(tokens);

  /** Withdraw access while the credential is being prepared. */
  async function closeDuringToken(input: Parameters<typeof issue>[0])
  {
    const grant = await issue(input);
    await closeConversation();
    return grant;
  }
  const issuance = vi.spyOn(tokens, SessionFrame.Turn);
  if (test.timing === duringToken)
    issuance.mockImplementationOnce(closeDuringToken);
  return issuance;
}

/** Refuse starts and renewals once the caller no longer has access. */
async function closeSafeAcknowledgements(test: CloseCase)
{
  const fixture = await replayFixture();
  let link: Awaited<ReturnType<typeof fixture.connect>> | undefined;
  try {
    const tokens = await bridgeTokens(fixture);
    const prepared = await prepareCloseRace(fixture, test);
    const start = prepared.start;
    const issuance = await injectCloseRace(fixture, test, tokens, prepared);
    link = await fixture.connect(tokens);

    /** Confirm the Computer is waking before reporting that it is ready again. */
    function resumed()
    {
      return fixture.messages.length > 0;
    }
    await until(resumed);

    /** Send the report and wait for the matching Server reply. */
    async function exchange(value: typeof start | typeof bob)
    {
      const count = fixture.messages.length;
      link!.peer.send(JSON.stringify(value));

      /** Wait for the expected Computer acknowledgement. */
      function replied()
      {
        return fixture.messages.length > count || link!.socket.readyState === 3;
      }
      await until(replied, 2000);
      assert.equal(link!.socket.readyState, link!.socket.OPEN);
      return fixture.messages.at(-1);
    }
    const refusal = { type: SessionFrame.Ack, sequence: 1, refused: 'Conversation is closed' };
    const exchangeCheck = expect(await exchange(start));
    exchangeCheck.toEqual(refusal);
    if (test.timing !== duringToken)
      assert.equal(issuance.mock.calls.length, 0);
    issuance.mockClear();
    const reads = countReads(fixture.store);
    const exchangeCheckAgain = expect(await exchange(start));
    exchangeCheckAgain.toEqual(refusal);
    const renewed = { ...start, sequence: 2, previousSequence: 1 };
    const renewedReply = expect(await exchange(renewed));
    renewedReply.toEqual({ ...refusal, sequence: 2 });
    const issuanceCheck = expect(issuance);
    issuanceCheck.not.toHaveBeenCalled();
    expectNoWholeReads(reads.calls);
    const rows = await history(fixture.store, computerStream);

    /** Count the Computer turn events left behind after revocation. */
    function isTurn(row: typeof rows[number])
    {
      return row.event.type.startsWith('computer.turn_');
    }
    const turns = rows.filter(isTurn);
    if (test.timing === beforeChange) {
      assert.equal(turns.length, 1);
      const eventCheck = expect(turns[0]?.event);
      eventCheck.toMatchObject({ type: SharedEvent.ComputerClosed,
        data: { status: WorkStatus.Failed, turnId: currentTurn } });
    } else {
      // Keep admitted work for cleanup until its computer confirms termination.
      assert.equal(turns.length, 1);
      assert.equal(turns[0]?.event.type, SharedEvent.ComputerStarted);
    }
    const bob = { ...start, sequence: 3, conversationId: ActorId.Bob,
      turnId: bobTurn, threadId: 'thread-bob' };
    const ack = await exchange(bob);
    const field = z.string();
    const required = field.min(1);
    const admitted = z.object({ type: z.literal(SessionFrame.Ack), sequence: z.literal(3),
      token: required, model: required });
    assert.equal(admitted.safeParse(ack).success, true);
    const ackCheck = expect(ack);
    ackCheck.not.toHaveProperty(SessionFrame.Refused);
    const replayed = await exchange(bob);
    assert.equal(admitted.safeParse(replayed).success, true);
  } finally {
    link?.socket.terminate();
    await link?.settled();
    vi.restoreAllMocks();
    await fixture.close();
  }
}
it.each(closeCases)('refuses starts and renewals with close on $subject at $timing',
  closeSafeAcknowledgements);

/** Record final reports even if the conversation closed before delivery. */
async function keepsLateReports(subject: ClosingSubject)
{
  const fixture = await replayFixture();
  let link: Awaited<ReturnType<typeof fixture.connect>> | undefined;
  try {
    await fixture.seed([envelope('test', subject, 'conversation.closed', {
      conversationId: ActorId.Alice, closedBy: ActorId.Alice,
    })]);
    link = await fixture.connect();

    /** Confirm the Computer is waking before reporting that it is ready again. */
    function resumed()
    {
      return fixture.messages.length > 0;
    }
    await until(resumed);
    const reports: ReplayedReport[] = [];
    const types = [SharedEvent.MessageDelta, SharedEvent.TurnCompleted, SharedEvent.OutputLost];
    for (const [index, type] of types.entries()) {
      const report = { sequence: index + 1, previousSequence: index,
        conversationId: ActorId.Alice, turnId: aliceTurn, assistantId: assistantIdExample,
        type, messageId: 'reply', text: 'Late text' };
      reports.push(report);
    }
    reports.push({ ...reports[0]!, sequence: 4, previousSequence: 0,
      conversationId: ActorId.Bob, turnId: bobTurn });
    for (const report of reports) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const count = fixture.messages.length;
        link.peer.send(JSON.stringify(report));

        /** Identify the bridge acknowledgement for the requested report. */
        function acknowledged()
        {
          return fixture.messages.length > count || link!.socket.readyState === 3;
        }
        await until(acknowledged, 2000);
        assert.equal(link.socket.readyState, link.socket.OPEN, link.rejection);
        const atCheck = expect(fixture.messages.at(-1));
        atCheck.toEqual({ type: SessionFrame.Ack, sequence: report.sequence });
      }
    }
    assert.equal(await reportPosition(fixture.store, 'test', computerIdExample), 4);
    const saved = await chatHistory(fixture.store, 'test', ActorId.Alice);

    /** Recognise a recorded Computer report for this request. */
    function hasReport(row: typeof saved[number])
    {
      return row.event.report !== undefined;
    }
    assert.equal(saved.filter(hasReport).length, 3);
    const closed = socketClose(link.peer);
    link.peer.send(JSON.stringify({ ...reports[0], text: 'Changed digest' }));
    const outcome = await closed;
    assert.equal(outcome[0], 1008);
    assert.equal(String(outcome[1]), alreadyUsed);
  } finally {
    link?.socket.terminate();
    await link?.settled();
    await fixture.close();
  }
}
it.each(closingSubjects)(
  'saves late reports after close on %s and keeps duplicate and digest checks', keepsLateReports);

/** Save a budget refusal without a reservation when recording is interrupted. */
async function recordsBudgetAdmissionRefusal(failure: typeof noFailure | typeof beforeChange | typeof afterChange)
{
  const fixture = await replayFixture([ActorId.Alice]);
  let link: Awaited<ReturnType<typeof fixture.connect>> | undefined;
  try {
    const actor = new BudgetActor(fixture.store, 'test');
    await actor.start(dailyCeilingCents, ceilingCents, 'personal-default');
    const ceiling = { scope: payingGroup, scopeId: 'personal-default',
      ceilingCents: 0, setBy: ActorId.Alice };
    const recoveredCeiling = { ...ceiling, ceilingCents };
    await actor.configure(ceiling);
    const computer = { assistantId: assistantIdExample, computerId: computerIdExample, generation: 1 };
    const ready = envelope('test', computerStream, SharedEvent.ComputerReady, computer);
    await fixture.seed([ready]);
    const member = { silo: 'test', memberId: ActorId.Alice };
    const message = { id: 'over-budget', conversationId: ActorId.Alice, text: 'Continue' };
    await chatCommand(fixture.store, member, message);
    const start = { sequence: 1, previousSequence: 0, conversationId: ActorId.Alice,
      turnId: 'over-budget', assistantId: assistantIdExample, type: SharedEvent.TurnStarted,
      threadId: 'thread-alice' };
    const append = fixture.store.append.bind(fixture.store);
    let interrupted = false;

    /** Lose the write or the reply at the requested point in the admission decision. */
    async function interruptDecision(command: Parameters<typeof append>[0])
    {
      const commandEvent = z.object({ type: z.string() });
      const candidate = commandEvent.parse(command.event);
      if (candidate.type !== decisionRecorded || interrupted || failure === noFailure) {
        return append(command);
      }
      interrupted = true;
      if (failure === afterChange)
        await append(command);
      throw new Error('Decision save connection lost');
    }
    const appendSpy = vi.spyOn(fixture.store, 'append');
    appendSpy.mockImplementation(interruptDecision);
    link = await fixture.connect();
    link.peer.send(JSON.stringify(start));
    if (failure !== noFailure) {
      /** Detect when the original Computer connection has closed. */
      function disconnected()
      {
        return link?.socket.readyState === 3;
      }
      await until(disconnected, 2000);
      await link.settled();
      const messagesCheck = expect(fixture.messages);
      messagesCheck.toEqual([{ type: SessionFrame.Resume, since: 0, approvalWaiting: true }]);
      await actor.configure(recoveredCeiling);
      fixture.messages.length = 0;
      link = await fixture.connect();
      link.peer.send(JSON.stringify(start));
    }

    /** Identify the bridge acknowledgement for the requested report. */
    function acknowledged()
    {
      return fixture.messages.length >= 2;
    }
    await until(acknowledged, 2000);
    const atCheck = expect(fixture.messages.at(-1));
    atCheck.toEqual({ type: SessionFrame.Ack, sequence: 1,
      refused: 'Turn stopped by a spending cap' });
    const decisions = await history(fixture.store, 'decision-*');
    assert.equal(decisions.length, 1);
    const dataCheck = expect(decisions[0]!.event.data);
    dataCheck.toMatchObject({
      conversationId: ActorId.Alice, turnId: 'over-budget', requesterId: ActorId.Alice,
      assistantId: assistantIdExample, route: 'model', outcome: deny, reason: budgetExhausted,
    });
    await actor.configure(recoveredCeiling);
    link.socket.terminate();
    await link.settled();
    link = await fixture.connect();
    fixture.messages.length = 0;
    link.peer.send(JSON.stringify(start));

    /** Check the repeated request still receives the recorded refusal. */
    function refusedAgain()
    {

      /** Identify an acknowledgement by message type and reported sequence. */
      function isAcknowledgement(value: AssistantReply)
      {
        return value.type === SessionFrame.Ack;
      }
      return fixture.messages.some(isAcknowledgement);
    }
    await until(refusedAgain, 2000);
    const atCheckAgain = expect(fixture.messages.at(-1));
    atCheckAgain.not.toHaveProperty('token');
    const historyCheck = expect(await history(fixture.store, 'decision-*'));
    historyCheck.toEqual(decisions);
    const budgets = await history(fixture.store, 'budget-test');

    /** Detect a budget reservation that a refusal must never create. */
    function isReservation(row: typeof budgets[number])
    {
      return row.event.type === budgetReserved;
    }
    const filterCheck = expect(budgets.filter(isReservation));
    filterCheck.toEqual([]);
  } finally {
    link?.socket.terminate();
    await link?.settled();
    await fixture.close();
  }
}
it.each([noFailure, beforeChange, afterChange] as const)(
  'records one budget refusal across recovery and a lost save (%s)', recordsBudgetAdmissionRefusal);
