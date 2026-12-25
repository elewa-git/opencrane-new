import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import type { CodexRequests } from '../../src/codex/notifications/requests.types.ts';
import { reportJournal, wireReport } from '../../src/reports/report-journal.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { fixture } from '../bridge/bridge-gate-fixture.ts';
import { restrictedExecution, FailureExample } from '../support/bridge-examples.ts';

type Computer = Awaited<ReturnType<typeof fixture>>;
const End = {
  Failed: 'failed notification',
  Closed: SessionExample.ThreadClosed,
  Disconnected: 'session EOF',
  Timeout: 'turn/start timeout',
  Refused: 'restricted tool',
} as const;
type Termination = (typeof End)[keyof typeof End];
const first = 'first';
const itemStarted = 'item/started';
const assistantReply = 'agentMessage';
const reasoningDelta = 'item/reasoning/summaryTextDelta';
const outputLost = 'agent.output_lost';
const attemptedShellInput = 'refused';
const privateExit = 'agent.private_exited';

async function waitForClose(socket: Computer['socket']): Promise<void>
{
  await once(socket, 'close');
}

function output(test: Computer, text: string)
{
  const threadId = 'thread-1';
  test.channel.notification({ method: SessionExample.MessageDelta,
    params: { threadId, itemId: 'reply', delta: text } });
  test.channel.notification({ method: reasoningDelta,
    params: { threadId, delta: text } });
  test.channel.notification({ method: SessionExample.ItemFinished, params: {
    threadId, item: { id: 'reply', type: assistantReply, text } } });
}

async function start(test: Computer)
{
  test.start(first, restrictedExecution);
  function running()
  {
    const started = expect(test.calls);
    started.toContain('turn/start:thread-1');
  }
  await vi.waitFor(running);
  await test.flush();
}

function holdStartReply(test: Computer)
{
  const response = Promise.withResolvers<{ turn: { id: string } }>();
  const createSession = test.driver.privateSession!.bind(test.driver);
  async function privateSession()
  {
    const session = await createSession();
    async function rpc<Method extends keyof CodexRequests>(
      method: Method, params: CodexRequests[Method],
    )
    {
      const result = await session.rpc(method, params);
      if (method === SessionExample.StartTurn)
        return response.promise;
      return result;
    }
    return { ...session, rpc };
  }
  test.driver.privateSession = privateSession;
  return response;
}

function terminate(test: Computer, cause: Termination, startReply: ReturnType<typeof holdStartReply>)
{
  if (cause === End.Disconnected) {
    test.exitPrivate();
  } else if (cause === End.Timeout) {
    startReply.reject(new Error('RPC timeout'));
  } else if (cause === End.Closed) {
    test.channel.notification({ method: cause, params: { threadId: 'thread-1' } });
  } else if (cause === End.Refused) {
    test.channel.notification({ method: itemStarted, params: {
      threadId: 'thread-1', item: { type: SessionExample.CommandItem, command: attemptedShellInput } } });
  } else {
    test.channel.notification({ method: SessionExample.FinishTurn, params: {
      threadId: 'thread-1', turn: { id: 'codex-thread-1', status: SessionExample.Failed } } });
  }
}

async function acknowledgeDelivered(test: Computer)
{
  const delivered = test.frames.splice(0);
  for (const frame of delivered) {
    test.send({ type: BridgeExample.Acknowledge, sequence: frame['sequence'] });
  }
  await test.flush();
}

async function clearsFailedReply(cause: Termination)
{
  const test = await fixture();
  const removal = Promise.withResolvers<void>();
  const grant = test.driver.grant.bind(test.driver);
  const startReply = holdStartReply(test);
  if (cause !== End.Timeout)
    startReply.resolve({ turn: { id: 'codex-thread-1' } });
  async function heldRemoval(...input: Parameters<typeof grant>)
  {
    await grant(...input);
    if (!input[2])
      await removal.promise;
  }
  try {
    await start(test);
    for (let index = 0; index < 20; index++) output(test, 'private-before-ending');
    await test.flush();
    const frames = expect(test.frames);
    frames.toHaveLength(33);
    test.driver.grant = heldRemoval;
    terminate(test, cause, startReply);
    await test.flush();
    const heldGrant = expect.soft(test.grants.has('thread-1'));
    heldGrant.toBe(false);
    output(test, 'private-after-ending');
    await acknowledgeDelivered(test);
    const delivered = expect.soft(JSON.stringify(test.frames));
    delivered.not.toMatch(/private-before-ending|private-after-ending/u);
    function lost(frame: JsonObject)
    {
      return frame['type'] === outputLost;
    }
    const lostEvents = expect.soft(test.frames.filter(lost));
    lostEvents.toHaveLength(28);
    test.frames.length = 0;
    test.send({ type: BridgeExample.Resume, since: 33 });
    await test.flush();
    const resumed = expect.soft(JSON.stringify(test.frames));
    resumed.not.toMatch(/private-before-ending|private-after-ending/u);
    removal.resolve();
    test.finish('thread-1');
    await test.flush();
    const beforeReplay = [...test.calls];
    test.frames.length = 0;
    const reconnected = await test.connect();
    await test.flush(reconnected);
    const reconnectedMessages = expect.soft(JSON.stringify(test.frames));
    reconnectedMessages.not.toMatch(/private-before-ending|private-after-ending/u);
    const operations = expect(test.calls);
    operations.toEqual(beforeReplay);
    const cold = reportJournal(test.driver);
    cold.load();
    const replay = cold.reports.map(wireReport);
    const coldReplay = expect(JSON.stringify(replay));
    coldReplay.not.toMatch(/private-before-ending|private-after-ending/u);
    const journal = expect(readFileSync(test.driver.journal, 'utf8'));
    journal
      .not.toMatch(/private-before-ending|private-after-ending/u);
    const reason = cause === End.Refused ? FailureExample.RestrictedTool : FailureExample.Model;
    function isTerminal(report: (typeof replay)[number])
    {
      return report.type === BridgeExample.Failed;
    }
    const failedReply = expect(replay.filter(isTerminal));
    failedReply.toMatchObject([{ type: BridgeExample.Failed, reason }]);
    const lastType = expect(replay.at(-1)?.type);
    lastType.toBe(privateExit);
    const removedGrant = expect(test.grants.has('thread-1'));
    removedGrant.toBe(false);
  } finally {
    removal.resolve();
    startReply.resolve({ turn: { id: 'codex-thread-1' } });
    await test.close();
  }
}

const terminations: Termination[] = [End.Failed, End.Closed, End.Disconnected,
  End.Timeout, End.Refused];
it.each(terminations)('clears queued private text and refuses later output after %s',
  clearsFailedReply);

async function clearsOnConnectionLoss(completed: boolean)
{
  const test = await fixture();
  try {
    await start(test);
    output(test, 'private-before-loss');
    if (completed)
      test.finish('thread-1');
    await test.flush();
    test.start('ordinary');
    function ordinaryRunning()
    {
      const ordinarySession = expect(test.calls);
      ordinarySession.toContain('turn/start:thread-2');
    }
    await vi.waitFor(ordinaryRunning);
    const beforeLoss = [...test.calls];
    const closed = waitForClose(test.socket);
    test.socket.terminate();
    await closed;
    const reconnected = await test.connect();
    await test.flush(reconnected);
    const privateGrant = expect.soft(test.grants.has('thread-1'));
    privateGrant.toBe(false);
    const ordinaryGrant = expect(test.grants.has('thread-2'));
    ordinaryGrant.toBe(true);
    output(test, 'private-after-loss');
    test.channel.notification({ method: SessionExample.MessageDelta, params: {
      threadId: 'thread-2', itemId: 'ordinary-reply', delta: 'ordinary-after-loss' } });
    await test.flush(reconnected);
    const lateMessages = expect.soft(JSON.stringify(test.frames));
    lateMessages.not.toContain('private-after-loss');
    test.frames.length = 0;
    reconnected.send(JSON.stringify({ type: BridgeExample.Resume, since: 0 }));
    await test.flush(reconnected);
    const privateReplay = expect.soft(JSON.stringify(test.frames));
    privateReplay.not.toMatch(/private-before-loss|private-after-loss/u);
    const ordinaryReplay = expect(JSON.stringify(test.frames));
    ordinaryReplay.toContain('ordinary-after-loss');
    const operations = expect(test.calls);
    operations.toEqual(beforeLoss);
    const journal = expect(readFileSync(test.driver.journal, 'utf8'));
    journal
      .not.toMatch(/private-before-loss|private-after-loss/u);
    function terminal(frame: JsonObject)
    {
      const type = frame['type'];
      return frame['turnId'] === first && (type === BridgeExample.Failed || type === BridgeExample.Completed);
    }
    const type = completed ? BridgeExample.Completed : BridgeExample.Failed;
    const terminalReports = expect.soft(test.frames.filter(terminal));
    terminalReports.toMatchObject([{ type }]);
  } finally {
    await test.close();
  }
}
it.each([false, true])('clears private replies on disconnect, keeping ordinary recovery (completed: %s)',
  clearsOnConnectionLoss);

async function cancelsPreparationOnDisconnect()
{
  const test = await fixture();
  const release = Promise.withResolvers<void>();
  const preparing = Promise.withResolvers<void>();
  const create = test.driver.privateSession!.bind(test.driver);
  async function privateSession()
  {
    preparing.resolve();
    await release.promise;
    return create();
  }
  test.driver.privateSession = privateSession;
  try {
    test.start(first, restrictedExecution);
    await preparing.promise;
    const closed = waitForClose(test.socket);
    test.socket.terminate();
    await closed;
    const reconnected = await test.connect();
    await test.flush(reconnected);
    release.resolve();
    await test.flush(reconnected);
    const created = expect.soft(test.calls);
    created.not.toContain('turn/start:thread-1');
    const installedGrants = expect.soft(test.grants.size);
    installedGrants.toBe(0);
    function failed(frame: JsonObject)
    {
      return frame['turnId'] === first && frame['type'] === BridgeExample.Failed;
    }
    const failures = expect.soft(test.frames.filter(failed));
    failures.toHaveLength(1);
  } finally {
    release.resolve();
    await test.close();
  }
}
it('cancels private preparation held across disconnect before it can install a grant',
  cancelsPreparationOnDisconnect);
