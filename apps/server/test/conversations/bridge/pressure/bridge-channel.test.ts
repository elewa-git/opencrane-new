import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { assert, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { until } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { artifactListSchema } from '@opencrane/events-files';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { BridgeExample } from '../../../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SessionExample } from '../../../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { computerChannel, pendingApprovals } from '../../../../../computer/test/support/bridge/channel.ts';
import {
  AccessRole, AssistantKind, MessageField, SharedEvent, SigningFormat, WorkStatus,
} from '../../examples.ts';
import { socketClose } from '../../../support/sockets/socket-close.ts';
import { readSocketMessage } from '../../../support/sockets/socket-inbox.ts';

const ChannelEvent = {
  /** Announce a decision to the waiting turn. */
  Settled: 'approval_settled',
  /** Decline a native prompt that bypasses the Server approval flow. */
  ConsentRefused: 'agent.native_consent_refused',
  /** Start and finish a tool call with the same approved identity. */
  ToolStarted: 'agent.tool_call_started',
  /** Report the end of that tool call. */
  ToolFinished: 'agent.tool_call_finished',
  /** End a connection by sending an unrecognised frame. */
  Invalid: 'invalid',
} as const;

const ReplyItem = {
  /** Return the text of the assistant's response. */
  Text: 'agentMessage',
  /** Pair a native tool request with its report. */
  Tool: 'mcpToolCall',
} as const;

const approvalGranted = 'approved';
const renewedGrant = 'fresh';
const listFiles = 'ls /workspace';

async function waitForSocket(socket: WebSocket, event: keyof WebSocket.WebSocketEventMap): Promise<void>
{
  await once(socket, event);
}

type ThreadStartReply = { thread: { id: string } };
type TurnStartReply = { turn: { id: string } };

it('authenticates, overlaps conversations and replays a strict report sequence after disconnect',
  replayAcrossDisconnect, 30_000);

async function replayAcrossDisconnect()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-`);
  let calls = 0;
  const approvals = pendingApprovals();
  const approvalResume = vi.spyOn(approvals, 'resume');
  const approvalSettled = vi.spyOn(approvals, 'settle');
  const turnModels: string[] = [];
  const { server, channel, listen } = computerChannel({
    rpc(method, input: Record<string, z.core.util.JSONType>)
    {
      if (method === SessionExample.StartThread)
        return Promise.resolve({ thread: { id: `thread-${++calls}` } });
      if (method === SessionExample.StartTurn) {
        const model = z.string();
        turnModels.push(model.parse(input['model']));
        channel.notification({
          method: SessionExample.MessageDelta,
          params: { threadId: input['threadId'], itemId: 'reply', delta: 'Hello' }
        });
      }
      return Promise.resolve({});
    },
    async grant()
    {
    },
    credential: () => ({
      value: 'short-lived-test-capability', expiresAt: Date.now() + 60_000
    }), journal: `${directory}/reports`,
  }, undefined, approvals);
  const address = await listen();
  const url = `ws://127.0.0.1:${address.port}/bridge`;
  let socket: WebSocket | undefined;
  const reports: { sequence: number; conversationId: string; type: string;
    activityLabel?: string | undefined }[] = [];
  async function connect(since: number, supported = false)
  {
    const ws = new WebSocket(url, { headers: { 'x-bridge-token': 'short-lived-test-capability' } });
    const schema = z.object({
      sequence: z.number(), conversationId: z.string(),
      type: z.string(), activityLabel: z.optional(z.string()),
    });
    function receive(raw: Buffer)
    {
      const report = readSocketMessage(raw, schema);
      reports.push(report);
      ws.send(JSON.stringify({
        type: BridgeExample.Acknowledge, sequence: report.sequence, token: 'test-turn',
        expiresAt: Date.now() + 120_000
      }));
    }
    ws.on('message', receive);
    const opened = waitForSocket(ws, 'open');
    const upgrade = z.tuple([z.instanceof(IncomingMessage)]);
    const [response] = upgrade.parse(await once(ws, 'upgrade'));
    assert.strictEqual(response.headers['x-opencrane-approval-waiting'], 'true');
    await opened;
    ws.send(JSON.stringify({ type: BridgeExample.Resume, since, approvalWaiting: supported }));
    return ws;
  }
  try {
    const bad = new WebSocket(url);
    function ignoreRefusal()
    {
    }
    bad.on('error', ignoreRefusal);
    await once(bad, 'unexpected-response');
    bad.terminate();
    socket = await connect(0, true);
    for (const conversationId of ['alice', 'bob']) socket.send(JSON.stringify({
      type: BridgeExample.Turn, id: conversationId, conversationId, assistantId: 'assistant',
      text: 'Hello', token: 'test-turn', expiresAt: Date.now() + 60_000
    }));
    function twoReports(type: string)
    {
      function matches(report: typeof reports[number])
      {
        return report.type === type;
      }
      return function receivedBoth()
      {
        const matching = reports.filter(matches);
        return matching.length === 2;
      };
    }
    await until(twoReports(BridgeExample.MessageDelta));
    const firstResume = expect(approvalResume);
    firstResume.toHaveBeenLastCalledWith(true);
    const settlement = { type: ChannelEvent.Settled, approvalId: 'a'.repeat(64), state: approvalGranted };
    socket.send(JSON.stringify(settlement));
    function approvalFinished()
    {
      return approvalSettled.mock.calls.length === 1;
    }
    await until(approvalFinished);
    const settlementCalls = expect(approvalSettled);
    settlementCalls.toHaveBeenCalledWith(settlement.approvalId, approvalGranted);
    assert.strictEqual(calls, 2);
    assert.deepEqual(turnModels, ['gpt-6.1-sol', 'gpt-6.1-sol']);
    channel.notification({
      method: 'item/reasoning/summaryTextDelta',
      params: { threadId: 'thread-1', delta: 'Checking the request.' }
    });
    channel.notification({ method: SessionExample.ItemFinished, params: { threadId: 'thread-1',
      item: { type: SessionExample.CommandItem, command: listFiles, exitCode: 0 } } });
    function isCommand(report: typeof reports[number])
    {
      return report.type === BridgeExample.CommandRan;
    }
    function commandReported()
    {
      return reports.some(isCommand);
    }
    await until(commandReported);
    assert.strictEqual(reports.find(isCommand)?.activityLabel, 'Listed files');
    channel.notification({ id: 17, method: 'mcpServer/elicitation/request',
      params: { threadId: 'thread-1', serverName: 'oc_0123456789',
        message: 'Private native consent request' } });
    function hasConsentRefusal()
    {
      return reports.some(isConsentRefusal);
    }
    function isConsentRefusal(report: typeof reports[number])
    {
      return report.type === ChannelEvent.ConsentRefused;
    }
    await until(hasConsentRefusal);
    const last = reports.at(-1)!.sequence;
    socket.terminate();
    await once(socket, 'close');
    channel.notification({
      method: SessionExample.FinishTurn,
      params: { threadId: 'thread-1', turn: { status: SessionExample.Completed } }
    });
    channel.notification({
      method: SessionExample.FinishTurn,
      params: { threadId: 'thread-2', turn: { status: SessionExample.Completed } }
    });
    socket = await connect(last);
    await until(twoReports(BridgeExample.Completed));
    const secondResume = expect(approvalResume);
    secondResume.toHaveBeenLastCalledWith(false);
    function sequence(report: typeof reports[number])
    {
      return report.sequence;
    }
    const expected: number[] = [];
    for (let number = 1; number <= reports.length; number++)
      expected.push(number);

    const received = reports.map(sequence);
    assert.deepEqual(received, expected);
    socket.send(JSON.stringify({
      type: BridgeExample.Turn, id: 'alice', conversationId: 'alice', assistantId: 'assistant',
      text: 'Hello', token: 'test-turn', expiresAt: Date.now() + 60_000
    }));
    assert.strictEqual(calls, 2);
  } finally {
    socket?.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('recovers the server connector from the NATS report sequence without gaps or duplicate events',
  recoverFromReportSequence, 30_000);

async function recoverFromReportSequence()
{
  const { natsFixture } = await import('@opencrane/event-store/testing');
  const { chatCommand, chatHistory } = await import('@opencrane/conversations/commands');
  const { connectBridge } = await import('../../../../src/chat/bridge.ts');
  const { reportPosition } = await import('../../../../src/chat/reports/reports.ts');
  const nats = await natsFixture(), directory = await mkdtemp(`${tmpdir()}/bridge-restart-`);

  const options = { silo: 'test', store: nats.store }, context = { silo: 'test', memberId: 'alice' };
  const joined = envelope('test', 'member-alice', SharedEvent.MemberJoined, {
    memberId: 'alice', email: 'alice@example.test', displayName: 'Alice',
    role: AccessRole.Member, invitationId: 'invite-alice',
  });
  await nats.seed([joined]);
  await chatCommand(nats.store, context, {
    id: 'create', conversationId: 'conversation', assistantId: 'assistant'
  });
  await chatCommand(nats.store, context, { id: 'message', conversationId: 'conversation', text: 'Hello' });
  const driver = {
    rpc: () => Promise.resolve({ thread: { id: 'thread' } }),
    grant: () => Promise.resolve(),
    credential: () => ({ value: 'short-lived-test', expiresAt: Date.now() + 60_000 }),
    journal: `${directory}/reports`,
  };
  const { server, channel, listen } = computerChannel(driver);
  const address = await listen();
  const connection = {
    url: `ws://127.0.0.1:${address.port}/bridge`, computerId: 'computer',
    assistantId: 'assistant', bearer: 'short-lived-test'
  };
  const key = generateKeyPairSync('ec', {
    namedCurve: 'P-256', privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' }
  });
  await writeFile(`${directory}/key.pem`, key.privateKey, { mode: 0o600 });
  const tokens = await tokenIssuer({
    privateKeyPath: `${directory}/key.pem`, issuer: 'https://bridge.test/'
  });
  let position = 0;
  for (const type of [SharedEvent.ComputerClaimed, SharedEvent.ComputerReady]) {
    const event = {
      id: type, commandId: type, type, silo: 'test',
      subject: 'computer-assistant', source: 'test',
      principal: { kind: MessageField.System, id: 'test' },
      time: new Date().toISOString(),
      data: {
        computerId: 'computer', assistantId: 'assistant', generation: 1,
        ...(type === SharedEvent.ComputerClaimed ? { tokenId: 'token:test' } : { podUid: 'pod' })
      },
    };
    const result = await nats.store.append({ expectedSequence: position, event });
    if (result.status !== WorkStatus.Appended)
      throw new Error('Computer fixture failed');
    position = result.sequence;
  }
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(2000, 20000, 'personal-default');
  await nats.store.append({
    expectedSequence: 0,
    event: envelope('test', 'assistant-assistant', SharedEvent.AssistantCreated, {
      assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal
    })
  });
  let link = await connectBridge(options, connection, tokens);
  let reconnect = false;
  function closed(code: number)
  {
    reconnect = code === 1011;
  }
  link.socket.on('close', closed);
  async function waitForPosition(expected: number)
  {
    async function reachedPosition()
    {
      try {
        // Match the production connector's next-poll recovery after unavailable persistence.
        if (reconnect) {
          await link.settled();
          link = await connectBridge(options, connection, tokens);
          link.socket.on('close', closed);
          reconnect = false;
        }
        return await reportPosition(nats.store, 'test', 'computer') === expected;
      } catch (error) {
        if (isEventStoreUnavailable(error)) {
          return false;
        }
        throw error;
      }
    }
    await until(reachedPosition);
  }
  try {
    link.socket.send(JSON.stringify({
      type: BridgeExample.Turn, id: 'message', conversationId: 'conversation', assistantId: 'assistant',
      text: 'Hello', token: 'short-lived-turn', expiresAt: Date.now() + 60_000
    }));
    await waitForPosition(1);
    channel.notification({
      method: SessionExample.MessageDelta,
      params: { threadId: 'thread', itemId: 'reply', delta: 'Hello back' }
    });
    await waitForPosition(2);
    link.socket.terminate();
    await once(link.socket, 'close');
    await link.settled();
    channel.notification({
      method: SessionExample.ItemFinished,
      params: { threadId: 'thread', item: { type: ReplyItem.Text, id: 'reply', text: 'Hello back' } }
    });
    channel.notification({
      method: SessionExample.FinishTurn, params: { threadId: 'thread', turn: { status: SessionExample.Completed } }
    });
    link = await connectBridge(options, connection, tokens);
    link.socket.on('close', closed);
    await waitForPosition(4);
    const history = await chatHistory(nats.store, 'test', 'conversation');
    const reports: number[] = [];
    for (const row of history) {
      if (row.event.report)
        reports.push(row.event.report.sequence);
    }
    assert.deepEqual(reports, [1, 2, 3, 4]);
  } finally {
    link.socket.terminate();
    await channel.close();
    server.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('reconnects after 121 seconds and executes the pending message once with a fresh grant',
  refreshGrantAfterExpiry);

async function refreshGrantAfterExpiry()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-refresh-`);
  const initial = Date.now();
  let now = initial, runs = 0;
  function currentTime()
  {
    return now;
  }
  const clock = vi.spyOn(Date, 'now');
  clock.mockImplementation(currentTime);
  const { server, channel, connect } = computerChannel({
    rpc(method)
    {
      if (method === SessionExample.StartTurn)
        runs++;
      return Promise.resolve({ thread: { id: 'thread' } });
    },
    grant(_thread, _conversation, token, expiry)
    {
      if (token !== renewedGrant || expiry <= now)
        return Promise.reject(new Error('Expired grant'));
      return Promise.resolve();
    },
    credential: () => ({ value: 'computer', expiresAt: now + 600_000 }), journal: `${directory}/reports`,
  });
  let socket = await connect('computer');
  try {
    const first = waitForSocket(socket, 'message');
    socket.send(JSON.stringify({ type: BridgeExample.Resume, since: 0 }));
    const input = {
      type: BridgeExample.Turn, id: 'message', conversationId: 'conversation', assistantId: 'assistant',
      text: 'Hello', token: 'old', expiresAt: initial + 120_000
    };
    socket.send(JSON.stringify(input));
    await first;
    socket.terminate();
    await once(socket, 'close');
    now += 121_000;
    socket = await connect('computer');
    socket.send(JSON.stringify({ type: BridgeExample.Resume, since: 1 }));
    socket.send(JSON.stringify({ ...input, token: renewedGrant, expiresAt: now + 120_000 }));
    socket.send(JSON.stringify({ type: BridgeExample.Acknowledge, sequence: 1, token: renewedGrant, expiresAt: now + 120_000 }));
    function hasRun()
    {
      return runs === 1;
    }
    await until(hasRun, 1000);
    assert.strictEqual(runs, 1);
  } finally {
    clock.mockRestore();
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('interrupts the requested Codex turn and retains the partial report',
  stopWithPartialReply);

async function stopWithPartialReply()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-stop-`);
  const reports: BridgeReportSummary[] = [];
  const { server, channel, listen } = computerChannel({
    rpc(method, params)
    {
      if (method === SessionExample.StartThread)
        return Promise.resolve({ thread: { id: 'thread' } });
      if (method === SessionExample.StartTurn) {
        channel.notification({
          method: SessionExample.MessageDelta,
          params: { threadId: 'thread', itemId: 'reply', delta: 'Partial' }
        });
        return Promise.resolve({ turn: { id: 'codex-turn' } });
      }
      // Compare a copy because these assertions would narrow the generic request itself.
      const request: { method: string; params: object } = { method, params };
      const interrupted = { threadId: 'thread', turnId: 'codex-turn' };
      assert.deepEqual(request, { method: SessionExample.InterruptTurn, params: interrupted });
      channel.notification({
        method: SessionExample.FinishTurn,
        params: { threadId: 'thread', turn: { status: SessionExample.Interrupted } }
      });
      return Promise.resolve({});
    },
    async grant()
    {
    }, credential: () => ({
      value: 'test', expiresAt: Date.now() + 60_000
    }), journal: `${directory}/reports`,
  });
  const address = await listen();
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/bridge`, { headers: { 'x-bridge-token': 'test' } });
  addReportCollector(socket, reports, acknowledgeReport);
  try {
    await once(socket, 'open');
    socket.send(JSON.stringify({ type: BridgeExample.Resume, since: 0 }));
    socket.send(JSON.stringify({
      type: BridgeExample.Turn, id: 'message', conversationId: 'conversation', assistantId: 'assistant',
      text: 'Hello', token: 'turn', expiresAt: Date.now() + 60_000
    }));
    await until(reportContainsText(reports, 'Partial'));
    socket.send(JSON.stringify({ type: BridgeExample.Stop, turnId: 'message', conversationId: 'conversation' }));
    await until(reportContainsType(reports, BridgeExample.Failed), 1500);
    function streamed(report: BridgeReportSummary)
    {
      return report.type === BridgeExample.MessageDelta;
    }
    assert.strictEqual(reports.find(streamed)?.text, 'Partial');
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('replays reports written before a channel restart without executing the turn again',
  replayJournalAfterRestart);

async function replayJournalAfterRestart()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-restart-journal-`);
  const journal = `${directory}/reports`;
  let starts = 0;
  const artifact = { id: 'a'.repeat(64), name: 'report.txt', size: 5, sha256: 'b'.repeat(64) };
  const driver = {
    artifactSnapshot()
    {
      return Promise.resolve({});
    },
    artifactList()
    {
      return Promise.resolve(starts ? [artifact] : []);
    },
    rpc(method: string)
    {
      if (method === SessionExample.StartThread) {
        return Promise.resolve({ thread: { id: 'thread' } });
      }
      if (method === SessionExample.StartTurn) {
        starts++;
        channel.notification({
          method: SessionExample.MessageDelta,
          params: { threadId: 'thread', delta: 'Saved' },
        });
      }
      return Promise.resolve({});
    },
    async grant()
    {
    },
    credential: testCredential,
    journal,
  };
  const bridge = computerChannel(driver);
  const { server, connect } = bridge;
  let channel = bridge.channel;
  const reports: BridgeReportSummary[] = [];
  let socket: WebSocket | undefined;
  try {
    socket = await connect('test');
    addReportCollector(socket, reports, acknowledgeReport);
    const initialResume = { type: BridgeExample.Resume, since: 0 };
    const firstTurn = { ...testTurn };
    socket.send(JSON.stringify(initialResume));
    socket.send(JSON.stringify(firstTurn));
    await until(reportContainsText(reports, 'Saved'));
    assert.strictEqual(starts, 1);
    channel.notification({
      method: SessionExample.FinishTurn,
      params: { threadId: 'thread', turn: { status: SessionExample.Completed } },
    });
    await until(reportContainsType(reports, BridgeExample.Completed));
    socket.terminate();
    await once(socket, 'close');
    socket = undefined;
    await channel.close();

    channel = bridge.restore();
    reports.length = 0;
    socket = await connect('test');
    addReportCollector(socket, reports, acknowledgeReport);
    const replayResume = { type: BridgeExample.Resume, since: 1 };
    socket.send(JSON.stringify(replayResume));
    await until(reportContainsSequenceAndText(reports, 2, 'Saved'));
    const replayedReports = reports.filter(hasSecondSequence);
    assert.deepEqual(replayedReports, [
      { sequence: 2, type: BridgeExample.MessageDelta, text: 'Saved' },
    ]);
    await until(reportContainsType(reports, BridgeExample.Completed));
    assert.deepEqual(reports.at(-1)?.artifacts, [artifact]);
    assert.strictEqual(starts, 1);
    const journalContents = await readFile(journal, 'utf8');
    const journalText = journalContents.trim();
    const journalRows = journalText.split('\n');
    assert.lengthOf(journalRows, 3);
  } finally {
    socket?.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('marks an executing turn failed when the channel restarts',
  failInterruptedTurn);

async function failInterruptedTurn()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-crash-recovery-`);
  const journal = `${directory}/reports`;
  const startedReport = {
    sequence: 1,
    previousSequence: 0,
    conversationId: 'conversation',
    turnId: 'message',
    assistantId: 'assistant',
    type: BridgeExample.Started,
    threadId: 'thread',
  };
  const startedReportLine = `${JSON.stringify(startedReport)}\n`;
  await writeFile(journal, startedReportLine);
  await writeFile(`${journal}.executions`, 'message\n');
  const driver = {
    rpc: rejectUnexpectedExecution,
    async grant()
    {
    },
    credential: testCredential,
    journal,
  };
  const { server, channel, connect } = computerChannel(driver);
  const reports: BridgeReportSummary[] = [];
  const socket = await connect('test');
  addReportCollector(socket, reports);
  try {
    const resume = { type: BridgeExample.Resume, since: 1 };
    socket.send(JSON.stringify(resume));
    await until(reportContainsType(reports, BridgeExample.Failed));
    assert.deepEqual(reports, [{ sequence: 2, type: BridgeExample.Failed }]);
    const journalContents = await readFile(journal, 'utf8');
    const journalText = journalContents.trim();
    const journalRows = journalText.split('\n');
    const reportTypes = journalRows.map(readReportType);
    assert.deepEqual(reportTypes, [BridgeExample.Started, BridgeExample.Failed]);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

function readReportType(line: string)
{
  const reportSchema = z.object({ type: z.string() });
  const report = reportSchema.parse(JSON.parse(line));
  return report.type;
}

it('recovers a started turn from a legacy journal without execution markers',
  recoverLegacyJournal);

async function recoverLegacyJournal()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-legacy-journal-`);
  const journal = `${directory}/reports`;
  const legacyStartedReport = {
    sequence: 1,
    conversationId: 'conversation',
    turnId: 'message',
    assistantId: 'assistant',
    type: BridgeExample.Started,
    threadId: 'thread',
  };
  const legacyStartedPacket = `${JSON.stringify(legacyStartedReport)}\n`;
  await writeFile(journal, legacyStartedPacket);

  const { server, channel, connect } = computerChannel({
    rpc: rejectUnexpectedExecution,
    async grant()
    {
    },
    credential: testCredential,
    journal,
  });
  const reports: BridgeReportSummary[] = [];
  const socket = await connect('test');
  addReportCollector(socket, reports);
  try {
    const resumeAfterFirstReport = { type: BridgeExample.Resume, since: 1 };
    socket.send(JSON.stringify(resumeAfterFirstReport));
    await until(reportContainsType(reports, BridgeExample.Failed));
    assert.deepEqual(reports, [{ sequence: 2, type: BridgeExample.Failed }]);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('stops a turn while thread start is pending before it can execute',
  stopPendingThread);

async function stopPendingThread()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-stop-preparing-`);
  let releaseThreadStart!: (value: ThreadStartReply) => void;
  let turnStarts = 0;
  function captureThreadStartRelease(resolve: (value: ThreadStartReply) => void)
  {
    releaseThreadStart = resolve;
  }
  const threadStart = new Promise<ThreadStartReply>(captureThreadStartRelease);
  const reports: BridgeReportSummary[] = [];
  const { server, channel, connect } = computerChannel({
    rpc(method)
    {
      if (method === SessionExample.StartThread) {
        return threadStart;
      }
      if (method === SessionExample.StartTurn) {
        turnStarts++;
      }
      return Promise.resolve({});
    },
    async grant()
    {
    },
    credential: testCredential,
    journal: `${directory}/reports`,
  });
  const socket = await connect('test');
  addReportCollector(socket, reports, acknowledgeReport);
  try {
    socket.send(JSON.stringify({ type: BridgeExample.Resume, since: 0 }));
    socket.send(JSON.stringify(testTurn));
    socket.send(JSON.stringify(testStop));
    const socketClosed = socketClose(socket);
    socket.send(JSON.stringify({ type: ChannelEvent.Invalid }));
    await socketClosed;
    releaseThreadStart({ thread: { id: 'thread' } });
    const resumedSocket = await connect('test');
    addReportCollector(resumedSocket, reports, acknowledgeReport);
    resumedSocket.send(JSON.stringify({ type: BridgeExample.Resume, since: 0 }));
    await until(reportContainsType(reports, BridgeExample.Failed));
    assert.strictEqual(turnStarts, 0);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('refuses a different turn delivered to an occupied conversation',
  refuseOccupiedConversation);

async function refuseOccupiedConversation()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-occupied-conversation-`);
  let releaseTurnStart!: (value: TurnStartReply) => void;
  let threadStarts = 0;
  function captureTurnStartRelease(resolve: (value: TurnStartReply) => void)
  {
    releaseTurnStart = resolve;
  }
  const turnStart = new Promise<TurnStartReply>(captureTurnStartRelease);
  const { server, channel, connect } = computerChannel({
    rpc(method)
    {
      if (method === SessionExample.StartThread) {
        threadStarts++;
        return Promise.resolve({ thread: { id: 'thread' } });
      }
      if (method === SessionExample.StartTurn) {
        return turnStart;
      }
      return Promise.resolve({});
    },
    async grant()
    {
    },
    credential: testCredential,
    journal: `${directory}/reports`,
  });
  const reports: BridgeReportSummary[] = [];
  let socket = await connect('test');
  addReportCollector(socket, reports, acknowledgeReport);
  try {
    socket.send(JSON.stringify({ type: BridgeExample.Resume, since: 0 }));
    socket.send(JSON.stringify(testTurn));
    await until(reportContainsType(reports, BridgeExample.Started));
    const otherTurn = { ...testTurn, id: 'other-message', text: 'Another request' };
    socket.send(JSON.stringify(otherTurn));
    const socketClosed = socketClose(socket);
    socket.send(JSON.stringify({ type: ChannelEvent.Invalid }));
    await socketClosed;
    releaseTurnStart({ turn: { id: 'codex-turn' } });
    assert.strictEqual(threadStarts, 1);
    channel.notification({
      method: SessionExample.FinishTurn,
      params: { threadId: 'thread', turn: { status: SessionExample.Completed } },
    });
    socket = await connect('test');
    addReportCollector(socket, reports, acknowledgeReport);
    const replay = { type: BridgeExample.Resume, since: 0 };
    socket.send(JSON.stringify(replay));
    await until(reportContainsType(reports, BridgeExample.Completed));
    assert.strictEqual(reports.some(isAdditionalTurnStartedReport), false);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('refuses turn dispatch before the socket has resumed',
  refuseBeforeResume);

async function refuseBeforeResume()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-dispatch-before-resume-`);
  let rpcCalls = 0;
  const { server, channel, connect } = computerChannel({
    rpc()
    {
      rpcCalls++;
      return Promise.resolve({});
    },
    async grant()
    {
    },
    credential: testCredential,
    journal: `${directory}/reports`,
  });
  const socket = await connect('test');
  try {
    const closed = socketClose(socket);
    socket.send(JSON.stringify(testTurn));
    await closed;
    assert.strictEqual(rpcCalls, 0);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

interface BridgeReportSummary
{
  artifacts?: ReturnType<typeof artifactListSchema.parse> | undefined;
  sequence: number;
  type: string;
  text?: string | undefined;
}

const testCredential = () => ({ value: 'test', expiresAt: Date.now() + 60_000 });

const testTurn = {
  type: BridgeExample.Turn,
  id: 'message',
  conversationId: 'conversation',
  assistantId: 'assistant',
  text: 'Hello',
  token: 'turn',
  expiresAt: Date.now() + 60_000,
};

const testStop = {
  type: BridgeExample.Stop,
  turnId: 'message',
  conversationId: 'conversation',
};

function rejectUnexpectedExecution()
{
  return Promise.reject(new Error('Recovery must not execute a turn'));
}

function addReportCollector(
  socket: WebSocket,
  reports: BridgeReportSummary[],
  acknowledge: (socket: WebSocket, report: BridgeReportSummary) => void = ignoreAcknowledgement,
)
{
  const reportSchema = z.object({
    sequence: z.number(),
    artifacts: artifactListSchema.optional(),
    type: z.string(),
    text: z.optional(z.string()),
  });
  function handleReport(raw: WebSocket.RawData)
  {
    if (!Buffer.isBuffer(raw))
      throw new Error('Expected a Computer report');

    const report = readSocketMessage(raw, reportSchema);
    reports.push(report);
    acknowledge(socket, report);
  }
  socket.on('message', handleReport);
}

function acknowledgeReport(socket: WebSocket, report: BridgeReportSummary)
{
  const acknowledgement = {
    type: BridgeExample.Acknowledge,
    sequence: report.sequence,
    token: 'turn',
    expiresAt: Date.now() + 60_000,
  };
  socket.send(JSON.stringify(acknowledgement));
}

function ignoreAcknowledgement()
{
}

function reportContainsType(reports: BridgeReportSummary[], type: string)
{
  function hasReportType(report: BridgeReportSummary)
  {
    return report.type === type;
  }
  return function containsReport()
  {
    return reports.some(hasReportType);
  };
}

function reportContainsText(reports: BridgeReportSummary[], text: string)
{
  function hasReportText(report: BridgeReportSummary)
  {
    return report.text === text;
  }
  return function containsReportText()
  {
    return reports.some(hasReportText);
  };
}

function reportContainsSequenceAndText(
  reports: BridgeReportSummary[],
  sequence: number,
  text: string,
)
{
  function hasSequenceAndText(report: BridgeReportSummary)
  {
    return report.sequence === sequence && report.text === text;
  }
  return function containsSequenceAndText()
  {
    return reports.some(hasSequenceAndText);
  };
}

function hasSecondSequence(report: BridgeReportSummary)
{
  return report.sequence === 2;
}

function isAdditionalTurnStartedReport(report: BridgeReportSummary)
{
  return report.type === BridgeExample.Started && report.sequence > 1;
}

it('retries a failed Stop after turn/start returns, retaining the active turn and its reports',
  retryFailedStop);

async function retryFailedStop()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-stop-race-`);
  let releaseTurnStart!: (value: TurnStartReply) => void;
  let interrupts = 0;
  function captureTurnStartRelease(resolve: (value: TurnStartReply) => void)
  {
    releaseTurnStart = resolve;
  }
  const turnStart = new Promise<TurnStartReply>(captureTurnStartRelease);
  const reports: BridgeReportSummary[] = [];
  const { server, channel, connect } = computerChannel({
    rpc(method)
    {
      if (method === SessionExample.StartThread) {
        return Promise.resolve({ thread: { id: 'thread' } });
      }
      if (method === SessionExample.StartTurn) {
        channel.notification({
          method: SessionExample.MessageDelta,
          params: { threadId: 'thread', itemId: 'reply', delta: 'Partial' },
        });
        return turnStart;
      }
      interrupts++;
      if (interrupts === 1) {
        return Promise.reject(new Error('Transport unavailable'));
      }
      channel.notification({
        method: SessionExample.FinishTurn,
        params: { threadId: 'thread', turn: { status: SessionExample.Interrupted } },
      });
      return Promise.resolve({});
    },
    async grant()
    {
    },
    credential: testCredential,
    journal: `${directory}/reports`,
  });
  let socket = await connect('test');
  addReportCollector(socket, reports, acknowledgeReport);
  const stop = { ...testStop };
  try {
    const resume = { type: BridgeExample.Resume, since: 0 };
    const turn = { ...testTurn };
    socket.send(JSON.stringify(resume));
    socket.send(JSON.stringify(turn));
    await until(reportContainsText(reports, 'Partial'));
    socket.send(JSON.stringify(stop));
    // A subsequent replay response proves the preceding Stop frame was processed.
    const reportCountBeforeReplay = reports.length;
    const replayArrived = () => reports.length > reportCountBeforeReplay;
    const interruptSent = () => interrupts === 1;
    socket.send(JSON.stringify(resume));
    await until(replayArrived);
    releaseTurnStart({ turn: { id: 'codex-turn' } });
    await until(interruptSent);
    assert.strictEqual(reports.some(isFailedTurnReport), false);
    socket.terminate();
    socket = await connect('test');
    addReportCollector(socket, reports, acknowledgeReport);
    socket.send(JSON.stringify(resume));
    channel.notification({
      method: SessionExample.MessageDelta,
      params: { threadId: 'thread', itemId: 'reply', delta: ' still running' },
    });
    await until(reportContainsText(reports, ' still running'));
    socket.send(JSON.stringify(stop));
    await until(reportContainsType(reports, BridgeExample.Failed));
    assert.strictEqual(interrupts, 2);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

function isFailedTurnReport(report: BridgeReportSummary)
{
  return report.type === BridgeExample.Failed;
}

async function keepsBridgeOpenAfterInvalidToolNotification()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-invalid-tool-`);
  let turnStarted = false;
  function rpc(method: string)
  {
    if (method === SessionExample.StartThread) {
      return Promise.resolve({ thread: { id: 'thread' } });
    }
    if (method === SessionExample.StartTurn)
      turnStarted = true;
    return Promise.resolve({ turn: { id: 'codex-turn' } });
  }
  async function grant()
  {
  }
  async function catalogue()
  {
  }
  async function discovered()
  {
  }
  const driver = { rpc, grant, catalogue, discovered, credential: testCredential,
    journal: `${directory}/reports` };
  const { server, channel, connect } = computerChannel(driver);
  const socket = await connect('test');
  const reports: BridgeReportSummary[] = [];
  addReportCollector(socket, reports, acknowledgeReport);
  try {
    const resume = { type: BridgeExample.Resume, since: 0 };
    const tool = { key: 'oc_0123456789', serverId: 'fixture', connectionId: 'installed',
      definitions: [], modes: {} };
    const turn = { ...testTurn, tools: [tool] };
    socket.send(JSON.stringify(resume));
    socket.send(JSON.stringify(turn));
    function started()
    {
      return turnStarted;
    }
    await until(started);
    const item = { type: ReplyItem.Tool, id: 'call_1', server: tool.key,
      tool: 'x'.repeat(201), status: SessionExample.Completed };
    function notify(method: string, reportedItem: typeof item)
    {
      const notification = { method, params: { threadId: 'thread', item: reportedItem } };
      channel.notification(notification);
    }
    notify('item/started', item);
    notify(SessionExample.ItemFinished, item);
    const valid = { ...item, id: 'functions.write:0', tool: 'write' };
    notify('item/started', valid);
    notify(SessionExample.ItemFinished, valid);
    const completed = { method: SessionExample.FinishTurn,
      params: { threadId: 'thread', turn: { status: SessionExample.Completed } } };
    channel.notification(completed);
    await until(reportContainsType(reports, BridgeExample.Completed));
    assert.deepEqual(reports, [
      { sequence: 1, type: BridgeExample.Started },
      { sequence: 2, type: ChannelEvent.ToolStarted },
      { sequence: 3, type: ChannelEvent.ToolFinished },
      { sequence: 4, type: BridgeExample.Completed },
    ]);
    assert.strictEqual(socket.readyState, WebSocket.OPEN);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}
it('keeps the bridge open and reports later work after an invalid tool notification',
  keepsBridgeOpenAfterInvalidToolNotification);
