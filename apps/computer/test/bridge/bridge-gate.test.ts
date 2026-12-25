import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { until } from '@opencrane/authz/testing';
import { z } from 'zod';
import type { JsonObject } from '../../src/json/message.types.ts';
import { fixture } from './bridge-gate-fixture.ts';
import type { CodexRequests } from '../../src/codex/notifications/requests.types.ts';
import { reportJournal } from '../../src/reports/report-journal.ts';
import type { BridgeReport } from '../../src/reports/report-journal.types.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { FailureExample, QuietProof } from '../support/bridge-examples.ts';

const gateEpoch = z.string();
const closeDetails = z.tuple([z.number(), z.instanceof(Buffer)]);
const termination = {
  SessionEnded: 'eof',
  Disconnected: 'socket',
} as const;

interface GatedTerminalCase
{
  status: string;
  type: string;
  reason: BridgeReport['reason'];
}

async function keepsTerminalOutcomeAfterComputerStop(testCase: GatedTerminalCase)
{
  const test = await fixture();
  const gate = await test.signedGate();
  function running()
  {
    return test.calls.includes('turn/start:thread-1');
  }
  function interrupted()
  {
    return test.calls.includes('turn/interrupt:thread-1');
  }
  function quiet()
  {
    return Boolean(test.receipt());
  }
  function isTerminal(report: BridgeReport)
  {
    return report.type === BridgeExample.Completed || report.type === BridgeExample.Failed;
  }
  try {
    test.start('first');
    await until(running);
    test.send(gate);
    await until(interrupted);
    const terminal = { id: 'codex-thread-1', status: testCase.status };
    const params = { threadId: 'thread-1', turn: terminal };
    const notification = { method: SessionExample.FinishTurn, params };
    test.channel.notification(notification);
    await until(quiet);

    const saved = reportJournal(test.driver);
    saved.load();
    const terminals = saved.reports.filter(isTerminal);
    const terminalReports = expect(terminals);
    terminalReports.toHaveLength(1);
    const savedTurn = expect(terminals[0]?.turnId);
    savedTurn.toBe('first');
    const savedOutcome = expect(terminals[0]?.type);
    savedOutcome.toBe(testCase.type);
    const savedReason = expect(terminals[0]?.reason);
    savedReason.toBe(testCase.reason);
  } finally {
    await test.close();
  }
}

const gatedTerminalCases: GatedTerminalCase[] = [
  { status: SessionExample.Failed, type: BridgeExample.Failed, reason: FailureExample.Model },
  { status: SessionExample.Completed, type: BridgeExample.Completed, reason: undefined },
  { status: SessionExample.Interrupted, type: BridgeExample.Failed, reason: FailureExample.Interrupted },
];

it.each(gatedTerminalCases)(
  'saves the $status outcome after a computer-wide stop',
  keepsTerminalOutcomeAfterComputerStop,
);

async function stopsEveryConversation()
{
  const test = await fixture();
  const gate = await test.signedGate();
  try {
    test.start('first');
    test.start('second', 'restricted');
    function bothRunning()
    {
      return test.calls.includes('turn/start:thread-2');
    }
    await until(bothRunning);
    test.send(gate);
    function interrupted()
    {
      return test.calls.includes('turn/interrupt:thread-2');
    }
    await until(interrupted, 2000);
    const accepted = test.frames.find(isAccepted);
    const gateReceipt = expect(accepted);
    gateReceipt.toMatchObject({ type: BridgeExample.Accepted, takeoverId: 'takeover',
      generation: 1, affectedTurnIds: ['first', 'second'] });
    const activeCalls = expect(test.calls);
    activeCalls.toContain('turn/interrupt:thread-1');
    const remainingGrants = expect(test.grants.size);
    remainingGrants.toBe(0);
    const remainingCatalogues = expect(test.catalogues.size);
    remainingCatalogues.toBe(0);
    const beforeStop = expect(test.receipt());
    beforeStop.toBeUndefined();
    test.finish('thread-1');
    await test.flush();
    const afterFirstCompletion = expect(test.receipt());
    afterFirstCompletion.toBeUndefined();
    test.finish('thread-2');
    function quiet()
    {
      return Boolean(test.receipt());
    }
    await until(quiet);
    const finalReceipt = expect(test.receipt());
    finalReceipt.toEqual({ type: BridgeExample.Quiet, takeoverId: 'takeover',
      generation: 1, affectedTurnIds: ['first', 'second'], epoch: test.receipt()?.['epoch'],
      interruptedTurnIds: ['first', 'second'], preparingTurnIds: [], runningTurnIds: [],
      loadedThreadIds: [], heldApprovalIds: [], executorProof: QuietProof.Unavailable,
      browserProof: QuietProof.Unavailable });
    const remainingThreads = expect(test.loaded.size);
    remainingThreads.toBe(0);
    const before = [...test.calls];
    test.start('late');
    test.send({ type: BridgeExample.FileBegin });
    await test.flush();
    const callsAfterStop = expect(test.calls);
    callsAfterStop.toEqual(before);
    test.send(await test.signedGate({ generation: 2 }));
    const closed = closeDetails.parse(await once(test.socket, 'close'));
    const closeCode = expect(closed[0]);
    closeCode.toBe(1008);
  } finally { await test.close(); }
}
it('closes all work before waiting for every terminal completion and unloaded threads',
  stopsEveryConversation);

async function cancelsLoading()
{
  const test = await fixture();
  const gate = await test.signedGate();
  const loading = Promise.withResolvers<{ thread: { id: string } }>();
  const original = test.driver.rpc.bind(test.driver);
  function rpc<Method extends keyof CodexRequests>(
    method: Method, params: CodexRequests[Method],
  )
  {
    if (method === SessionExample.StartThread)
      return loading.promise;
    return original(method, params);
  }
  test.driver.rpc = rpc;
  try {
    test.start('first');
    await test.flush();
    test.send(gate);
    await test.flush();
    const leftoverCatalogues = expect(test.catalogues.size);
    leftoverCatalogues.toBe(0);
    test.loaded.add('late-thread');
    loading.resolve({ thread: { id: 'late-thread' } });
    function quiet()
    {
      return Boolean(test.receipt());
    }
    await until(quiet);
    const leftoverGrants = expect(test.grants.size);
    leftoverGrants.toBe(0);
    const remainingThreads = expect(test.loaded.size);
    remainingThreads.toBe(0);
    const callsAfterCancellation = expect(test.calls);
    callsAfterCancellation.not.toContain('turn/start:late-thread');
  } finally { await test.close(); }
}
it('unloads a late preparation without granting or starting it', cancelsLoading);

async function repeatsAfterReconnect()
{
  const test = await fixture();
  const gate = await test.signedGate();
  try {
    test.send(gate);
    function quiet()
    {
      return Boolean(test.receipt());
    }
    await until(quiet);
    const epoch = test.receipt()?.['epoch'];
    test.frames.length = 0;
    test.loaded.add('unexpected-thread');
    const socket = await test.connect();
    socket.send(JSON.stringify(gate));
    await until(quiet);
    const repeatedEpoch = expect(test.receipt()?.['epoch']);
    repeatedEpoch.toBe(epoch);
    const remainingThreads = expect(test.loaded.size);
    remainingThreads.toBe(0);
    const replayedCalls = expect(test.calls);
    replayedCalls.toContain('thread/unsubscribe:unexpected-thread');
    socket.send(JSON.stringify(await test.signedGate({ takeoverId: 'another' })));
    const closed = closeDetails.parse(await once(socket, 'close'));
    const closeCode = expect(closed[0]);
    closeCode.toBe(1008);
  } finally { await test.close(); }
}
it('gates an idle computer and repeats inventory checks with the same epoch on reconnect',
  repeatsAfterReconnect);

async function refusesLateGrant(renewal: boolean, installing: boolean)
{
  const test = await fixture();
  const gate = await test.signedGate();
  const pending = Promise.withResolvers<void>();
  let delayed = !renewal && installing;
  let entered = false;
  const grant = test.driver.grant.bind(test.driver);
  async function install(thread: string, conversation: string, token: string, expires: number,
    turnId: string)
  {
    if (delayed && token) {
      entered = true;
      await pending.promise;
    }
    await grant(thread, conversation, token, expires, turnId);
  }
  test.driver.grant = install;
  try {
    if (!renewal && !installing)
      test.pauseAcks();
    test.start('first');
    function started()
    {
      return test.frames.length > 0;
    }
    await until(started);
    let refused: Promise<void> | undefined;
    if (renewal) {
      function running()
      {
        return test.calls.includes('turn/start:thread-1');
      }
      await until(running);
      if (!installing)
        test.pauseAcks();
      delayed = installing;
      const renewing = test.channel.renew('thread-1');
      const renewalResult = expect(renewing);
      if (installing)
        refused = renewalResult.resolves.toBeUndefined();
      else
        refused = renewalResult.rejects.toThrow('Turn ended');
    }
    function grantPending()
    {
      return entered;
    }
    if (installing)
      await until(grantPending);
    test.send(gate);
    await test.flush();
    test.send({ type: BridgeExample.Acknowledge, sequence: 1, token: 'late', expiresAt: Date.now() + 60_000 });
    await test.flush();
    if (installing) {
      test.channel.notification({ method: SessionExample.ThreadClosed, params: { threadId: 'thread-1' } });
    }
    pending.resolve();
    await refused;
    await test.flush();
    const remainingGrants = expect(test.grants.size);
    remainingGrants.toBe(0);
    if (renewal && installing)
      return;
    if (renewal)
      test.finish('thread-1');
    function quiet()
    {
      return Boolean(test.receipt());
    }
    await until(quiet);
  } finally { await test.close(); }
}
it.each([[false, false], [true, false], [false, true], [true, true]])(
  'refuses a late grant with renewal %s and installation %s', refusesLateGrant);

async function doesNotInferQuiet(cause: string)
{
  const test = await fixture();
  const gate = await test.signedGate();
  try {
    test.start('first', 'restricted');
    function running()
    {
      return test.calls.includes('turn/start:thread-1');
    }
    await until(running);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    test.send(gate);
    await test.flush();
    if (cause === SessionExample.ThreadClosed) {
      test.channel.notification({ method: cause, params: { threadId: 'thread-1' } });
    } else if (cause === termination.SessionEnded) {
      test.exitPrivate();
    } else {
      test.socket.terminate();
      const reconnected = await test.connect();
      reconnected.send(JSON.stringify(gate));
      await test.flush(reconnected);
    }
    await vi.advanceTimersByTimeAsync(30_000);
    vi.useRealTimers();
    function unavailable()
    {
      return test.frames.some(isUnavailable);
    }
    function isUnavailable(frame: JsonObject)
    {
      return frame['type'] === BridgeExample.Unavailable;
    }
    await until(unavailable);
    const absentReceipt = expect(test.receipt());
    absentReceipt.toBeUndefined();
    if (cause !== termination.Disconnected) {
      test.start('late');
      await test.flush();
    }
    const callsAfterStop = expect(test.calls);
    callsAfterStop.not.toContain('thread/start:thread-2');
  } finally {
    vi.useRealTimers();
    await test.close();
  }
}
it.each([SessionExample.ThreadClosed, termination.SessionEnded, termination.Disconnected])(
  'returns unavailable at thirty seconds after %s without terminal proof',
  doesNotInferQuiet);

function isAccepted(frame: JsonObject)
{
  return frame['type'] === BridgeExample.Accepted;
}

async function acceptsBeforeResume()
{
  const test = await fixture();
  try {
    test.start('first');
    function running()
    {
      return test.calls.includes('turn/start:thread-1');
    }
    await until(running);
    const gate = await test.signedGate();
    let epoch: string | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const socket = await test.connect(false);
      test.frames.length = 0;
      socket.send(JSON.stringify(gate));
      await test.flush(socket);
      const accepted = test.frames.find(isAccepted);
      const gateReceipt = expect(accepted);
      gateReceipt.toMatchObject({ type: BridgeExample.Accepted, takeoverId: 'takeover',
        generation: 1, affectedTurnIds: ['first', 'second'] });
      if (attempt === 0)
        epoch = gateEpoch.parse(accepted?.['epoch']);
      const repeatedEpoch = expect(accepted?.['epoch']);
      repeatedEpoch.toBe(epoch);
      const pendingReceipt = expect(test.receipt());
      pendingReceipt.toBeUndefined();
      const observedFrames = expect(test.frames);
      observedFrames.toHaveLength(1);
      const activeCalls = expect(test.calls);
      activeCalls.toContain('turn/interrupt:thread-1');
      socket.terminate();
    }
  } finally {
    test.finish('thread-1');
    await test.close();
  }
}
it('acknowledges active work before resume on every reconnect, without claiming completion',
  acceptsBeforeResume);

async function waitsForPreparedRoutineExit()
{
  const lifetime = Promise.withResolvers<void>();
  const test = await fixture(true, lifetime.promise);
  function prepared()
  {
    function isPrepared(frame: JsonObject)
    {
      return frame['type'] === BridgeExample.Prepared;
    }
    return test.frames.some(isPrepared);
  }
  function quiet()
  {
    return Boolean(test.receipt());
  }
  try {
    const request = { type: BridgeExample.Prepare, id: 'routine-turn', conversationId: 'routine-chat',
      assistantId: 'assistant', requesterId: 'alice', expiresAt: Date.now() + 50_000 };
    test.send(request);
    await until(prepared);
    test.send(await test.signedGate());
    await test.flush();
    await delay(100);
    const beforeExit = expect(test.receipt());
    beforeExit.toBeUndefined();
    lifetime.resolve();
    await until(quiet);
    const callsAfterExit = expect(test.calls);
    callsAfterExit.not.toContain('turn/start:thread-1');
  } finally {
    lifetime.resolve();
    await test.close();
  }
}
it('waits for an unused routine process to exit before confirming computer Stop',
  waitsForPreparedRoutineExit);
