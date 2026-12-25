import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { assert, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { tokenIssuer } from '@opencrane/auth';
import { until } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { artifactListSchema } from '@opencrane/events/file-events';
import { BudgetActor } from '@opencrane/models';
import { computerChannel, pendingApprovals } from '../../computer/test/support/bridge/channel.ts';
import { socketClose } from './support/sockets/socket-close.ts';
import { readSocketMessage } from './support/sockets/socket-inbox.ts';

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
      if (method === 'thread/start')
        return Promise.resolve({ thread: { id: `thread-${++calls}` } });
      if (method === 'turn/start') {
        const model = z.string();
        turnModels.push(model.parse(input['model']));
        channel.notification({
          method: 'item/agentMessage/delta',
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
        type: 'ack', sequence: report.sequence, token: 'test-turn',
        expiresAt: Date.now() + 120_000
      }));
    }
    ws.on('message', receive);
    const opened = waitForSocket(ws, 'open');
    const upgrade = z.tuple([z.instanceof(IncomingMessage)]);
    const [response] = upgrade.parse(await once(ws, 'upgrade'));
    assert.strictEqual(response.headers['x-opencrane-approval-waiting'], 'true');
    await opened;
    ws.send(JSON.stringify({ type: 'resume', since, approvalWaiting: supported }));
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
      type: 'turn', id: conversationId, conversationId, assistantId: 'assistant',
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
    await until(twoReports('agent.message_delta'));
    const firstResume = expect(approvalResume);
    firstResume.toHaveBeenLastCalledWith(true);
    const settlement = { type: 'approval_settled', approvalId: 'a'.repeat(64), state: 'approved' };
    socket.send(JSON.stringify(settlement));
    function approvalFinished()
    {
      return approvalSettled.mock.calls.length === 1;
    }
    await until(approvalFinished);
    const settlementCalls = expect(approvalSettled);
    settlementCalls.toHaveBeenCalledWith(settlement.approvalId, 'approved');
    assert.strictEqual(calls, 2);
    assert.deepEqual(turnModels, ['gpt-6.1-sol', 'gpt-6.1-sol']);
    channel.notification({
      method: 'item/reasoning/summaryTextDelta',
      params: { threadId: 'thread-1', delta: 'Checking the request.' }
    });
    channel.notification({ method: 'item/completed', params: { threadId: 'thread-1',
      item: { type: 'commandExecution', command: 'ls /workspace', exitCode: 0 } } });
    function isCommand(report: typeof reports[number])
    {
      return report.type === 'agent.command_ran';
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
      return report.type === 'agent.native_consent_refused';
    }
    await until(hasConsentRefusal);
    const last = reports.at(-1)!.sequence;
    socket.terminate();
    await once(socket, 'close');
    channel.notification({
      method: 'turn/completed',
      params: { threadId: 'thread-1', turn: { status: 'completed' } }
    });
    channel.notification({
      method: 'turn/completed',
      params: { threadId: 'thread-2', turn: { status: 'completed' } }
    });
    socket = await connect(last);
    await until(twoReports('agent.turn_completed'));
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
      type: 'turn', id: 'alice', conversationId: 'alice', assistantId: 'assistant',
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
  const { connectBridge } = await import('../src/chat/bridge.ts');
  const { reportPosition } = await import('../src/chat/reports.ts');
  const nats = await natsFixture(), directory = await mkdtemp(`${tmpdir()}/bridge-restart-`);

  const options = { silo: 'test', store: nats.store }, context = { silo: 'test', memberId: 'alice' };
  const joined = envelope('test', 'member-alice', 'member.joined', {
    memberId: 'alice', email: 'alice@example.test', displayName: 'Alice',
    role: 'member', invitationId: 'invite-alice',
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
    namedCurve: 'P-256', privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  });
  await writeFile(`${directory}/key.pem`, key.privateKey, { mode: 0o600 });
  const tokens = await tokenIssuer({
    privateKeyPath: `${directory}/key.pem`, issuer: 'https://bridge.test/'
  });
  let position = 0;
  for (const type of ['computer.claimed', 'computer.ready']) {
    const event = {
      id: type, commandId: type, type, silo: 'test',
      subject: 'computer-assistant', source: 'test',
      principal: { kind: 'system' as const, id: 'test' },
      time: new Date().toISOString(),
      data: {
        computerId: 'computer', assistantId: 'assistant', generation: 1,
        ...(type === 'computer.claimed' ? { tokenId: 'token:test' } : { podUid: 'pod' })
      },
    };
    const result = await nats.store.append({ expectedSequence: position, event });
    if (result.status !== 'appended')
      throw new Error('Computer fixture failed');
    position = result.sequence;
  }
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(2000, 20000, 'personal-default');
  await nats.store.append({
    expectedSequence: 0,
    event: envelope('test', 'assistant-assistant', 'assistant.created', {
      assistantId: 'assistant', ownerId: 'alice', kind: 'personal'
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
      type: 'turn', id: 'message', conversationId: 'conversation', assistantId: 'assistant',
      text: 'Hello', token: 'short-lived-turn', expiresAt: Date.now() + 60_000
    }));
    await waitForPosition(1);
    channel.notification({
      method: 'item/agentMessage/delta',
      params: { threadId: 'thread', itemId: 'reply', delta: 'Hello back' }
    });
    await waitForPosition(2);
    link.socket.terminate();
    await once(link.socket, 'close');
    await link.settled();
    channel.notification({
      method: 'item/completed',
      params: { threadId: 'thread', item: { type: 'agentMessage', id: 'reply', text: 'Hello back' } }
    });
    channel.notification({
      method: 'turn/completed', params: { threadId: 'thread', turn: { status: 'completed' } }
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
      if (method === 'turn/start')
        runs++;
      return Promise.resolve({ thread: { id: 'thread' } });
    },
    grant(_thread, _conversation, token, expiry)
    {
      if (token !== 'fresh' || expiry <= now)
        return Promise.reject(new Error('Expired grant'));
      return Promise.resolve();
    },
    credential: () => ({ value: 'computer', expiresAt: now + 600_000 }), journal: `${directory}/reports`,
  });
  let socket = await connect('computer');
  try {
    const first = waitForSocket(socket, 'message');
    socket.send(JSON.stringify({ type: 'resume', since: 0 }));
    const input = {
      type: 'turn', id: 'message', conversationId: 'conversation', assistantId: 'assistant',
      text: 'Hello', token: 'old', expiresAt: initial + 120_000
    };
    socket.send(JSON.stringify(input));
    await first;
    socket.terminate();
    await once(socket, 'close');
    now += 121_000;
    socket = await connect('computer');
    socket.send(JSON.stringify({ type: 'resume', since: 1 }));
    socket.send(JSON.stringify({ ...input, token: 'fresh', expiresAt: now + 120_000 }));
    socket.send(JSON.stringify({ type: 'ack', sequence: 1, token: 'fresh', expiresAt: now + 120_000 }));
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
      if (method === 'thread/start')
        return Promise.resolve({ thread: { id: 'thread' } });
      if (method === 'turn/start') {
        channel.notification({
          method: 'item/agentMessage/delta',
          params: { threadId: 'thread', itemId: 'reply', delta: 'Partial' }
        });
        return Promise.resolve({ turn: { id: 'codex-turn' } });
      }
      assert.strictEqual(method, 'turn/interrupt');
      const interrupted = expect(params);
      interrupted.toEqual({ threadId: 'thread', turnId: 'codex-turn' });
      channel.notification({
        method: 'turn/completed',
        params: { threadId: 'thread', turn: { status: 'interrupted' } }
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
    socket.send(JSON.stringify({ type: 'resume', since: 0 }));
    socket.send(JSON.stringify({
      type: 'turn', id: 'message', conversationId: 'conversation', assistantId: 'assistant',
      text: 'Hello', token: 'turn', expiresAt: Date.now() + 60_000
    }));
    await until(reportContainsText(reports, 'Partial'));
    socket.send(JSON.stringify({ type: 'stop', turnId: 'message', conversationId: 'conversation' }));
    await until(reportContainsType(reports, 'agent.turn_failed'), 1500);
    function streamed(report: BridgeReportSummary)
    {
      return report.type === 'agent.message_delta';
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
      if (method === 'thread/start') {
        return Promise.resolve({ thread: { id: 'thread' } });
      }
      if (method === 'turn/start') {
        starts++;
        channel.notification({
          method: 'item/agentMessage/delta',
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
    const initialResume = { type: 'resume', since: 0 };
    const firstTurn = { ...testTurn };
    socket.send(JSON.stringify(initialResume));
    socket.send(JSON.stringify(firstTurn));
    await until(reportContainsText(reports, 'Saved'));
    assert.strictEqual(starts, 1);
    channel.notification({
      method: 'turn/completed',
      params: { threadId: 'thread', turn: { status: 'completed' } },
    });
    await until(reportContainsType(reports, 'agent.turn_completed'));
    socket.terminate();
    await once(socket, 'close');
    socket = undefined;
    await channel.close();

    channel = bridge.restore();
    reports.length = 0;
    socket = await connect('test');
    addReportCollector(socket, reports, acknowledgeReport);
    const replayResume = { type: 'resume', since: 1 };
    socket.send(JSON.stringify(replayResume));
    await until(reportContainsSequenceAndText(reports, 2, 'Saved'));
    const replayedReports = reports.filter(hasSecondSequence);
    assert.deepEqual(replayedReports, [
      { sequence: 2, type: 'agent.message_delta', text: 'Saved' },
    ]);
    await until(reportContainsType(reports, 'agent.turn_completed'));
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
    type: 'agent.turn_started',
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
    const resume = { type: 'resume', since: 1 };
    socket.send(JSON.stringify(resume));
    await until(reportContainsType(reports, 'agent.turn_failed'));
    assert.deepEqual(reports, [{ sequence: 2, type: 'agent.turn_failed' }]);
    const journalContents = await readFile(journal, 'utf8');
    const journalText = journalContents.trim();
    const journalRows = journalText.split('\n');
    const reportTypes = journalRows.map(readReportType);
    assert.deepEqual(reportTypes, ['agent.turn_started', 'agent.turn_failed']);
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
    type: 'agent.turn_started',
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
    const resumeAfterFirstReport = { type: 'resume', since: 1 };
    socket.send(JSON.stringify(resumeAfterFirstReport));
    await until(reportContainsType(reports, 'agent.turn_failed'));
    assert.deepEqual(reports, [{ sequence: 2, type: 'agent.turn_failed' }]);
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
      if (method === 'thread/start') {
        return threadStart;
      }
      if (method === 'turn/start') {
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
    socket.send(JSON.stringify({ type: 'resume', since: 0 }));
    socket.send(JSON.stringify(testTurn));
    socket.send(JSON.stringify(testStop));
    const socketClosed = socketClose(socket);
    socket.send(JSON.stringify({ type: 'invalid' }));
    await socketClosed;
    releaseThreadStart({ thread: { id: 'thread' } });
    const resumedSocket = await connect('test');
    addReportCollector(resumedSocket, reports, acknowledgeReport);
    resumedSocket.send(JSON.stringify({ type: 'resume', since: 0 }));
    await until(reportContainsType(reports, 'agent.turn_failed'));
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
      if (method === 'thread/start') {
        threadStarts++;
        return Promise.resolve({ thread: { id: 'thread' } });
      }
      if (method === 'turn/start') {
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
    socket.send(JSON.stringify({ type: 'resume', since: 0 }));
    socket.send(JSON.stringify(testTurn));
    await until(reportContainsType(reports, 'agent.turn_started'));
    const otherTurn = { ...testTurn, id: 'other-message', text: 'Another request' };
    socket.send(JSON.stringify(otherTurn));
    const socketClosed = socketClose(socket);
    socket.send(JSON.stringify({ type: 'invalid' }));
    await socketClosed;
    releaseTurnStart({ turn: { id: 'codex-turn' } });
    assert.strictEqual(threadStarts, 1);
    channel.notification({
      method: 'turn/completed',
      params: { threadId: 'thread', turn: { status: 'completed' } },
    });
    socket = await connect('test');
    addReportCollector(socket, reports, acknowledgeReport);
    const replay = { type: 'resume', since: 0 };
    socket.send(JSON.stringify(replay));
    await until(reportContainsType(reports, 'agent.turn_completed'));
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
  type: 'turn',
  id: 'message',
  conversationId: 'conversation',
  assistantId: 'assistant',
  text: 'Hello',
  token: 'turn',
  expiresAt: Date.now() + 60_000,
};

const testStop = {
  type: 'stop',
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
    type: 'ack',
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
  return report.type === 'agent.turn_started' && report.sequence > 1;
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
      if (method === 'thread/start') {
        return Promise.resolve({ thread: { id: 'thread' } });
      }
      if (method === 'turn/start') {
        channel.notification({
          method: 'item/agentMessage/delta',
          params: { threadId: 'thread', itemId: 'reply', delta: 'Partial' },
        });
        return turnStart;
      }
      interrupts++;
      if (interrupts === 1) {
        return Promise.reject(new Error('Transport unavailable'));
      }
      channel.notification({
        method: 'turn/completed',
        params: { threadId: 'thread', turn: { status: 'interrupted' } },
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
    const resume = { type: 'resume', since: 0 };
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
      method: 'item/agentMessage/delta',
      params: { threadId: 'thread', itemId: 'reply', delta: ' still running' },
    });
    await until(reportContainsText(reports, ' still running'));
    socket.send(JSON.stringify(stop));
    await until(reportContainsType(reports, 'agent.turn_failed'));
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
  return report.type === 'agent.turn_failed';
}

async function keepsBridgeOpenAfterInvalidToolNotification()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-invalid-tool-`);
  let turnStarted = false;
  function rpc(method: string)
  {
    if (method === 'thread/start') {
      return Promise.resolve({ thread: { id: 'thread' } });
    }
    if (method === 'turn/start')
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
    const resume = { type: 'resume', since: 0 };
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
    const item = { type: 'mcpToolCall', id: 'call_1', server: tool.key,
      tool: 'x'.repeat(201), status: 'completed' };
    function notify(method: string, reportedItem: typeof item)
    {
      const notification = { method, params: { threadId: 'thread', item: reportedItem } };
      channel.notification(notification);
    }
    notify('item/started', item);
    notify('item/completed', item);
    const valid = { ...item, id: 'functions.write:0', tool: 'write' };
    notify('item/started', valid);
    notify('item/completed', valid);
    const completed = { method: 'turn/completed',
      params: { threadId: 'thread', turn: { status: 'completed' } } };
    channel.notification(completed);
    await until(reportContainsType(reports, 'agent.turn_completed'));
    assert.deepEqual(reports, [
      { sequence: 1, type: 'agent.turn_started' },
      { sequence: 2, type: 'agent.tool_call_started' },
      { sequence: 3, type: 'agent.tool_call_finished' },
      { sequence: 4, type: 'agent.turn_completed' },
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
