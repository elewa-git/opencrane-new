import { expect, it, vi } from 'vitest';
import type { CodexRequests } from '../../src/codex/notifications/requests.types.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import {
  FailureExample, memoryFreeExecution, restrictedExecution,
} from '../support/bridge-examples.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { fixture } from '../bridge/bridge-gate-fixture.ts';
import { sessionRunnerFixture } from '../support/sessions/session-runner-fixture.ts';

const Clearance = {
  Personal: 'personal',
  MemoryFree: memoryFreeExecution,
  Shared: 'shared',
} as const;
type ClearanceCase = typeof Clearance[keyof typeof Clearance];
type Execution = typeof memoryFreeExecution | typeof restrictedExecution;
const sharedOnly = 'shared_only';
const printDirectory = 'pwd';

async function countsHeldPreparation()
{
  const test = sessionRunnerFixture();
  const release = Promise.withResolvers<void>();
  const create = test.driver.privateSession!.bind(test.driver);
  async function heldSession()
  {
    const session = await create();
    await release.promise;
    return session;
  }
  test.driver.privateSession = heldSession;
  const first = test.runner.start(test.input('first'));
  const second = test.runner.start(test.input('second'));
  let third = Promise.resolve();
  try {
    const heldSessions = expect(test.sessions);
    heldSessions.toHaveLength(2);
    third = test.runner.start(test.input('third'));
    const beforeRelease = expect(test.sessions);
    beforeRelease.toHaveLength(2);
    const beforeAdmission = expect(test.reports);
    beforeAdmission.toEqual([]);
    release.resolve();
    await Promise.all([first, second, third]);
    test.finish();
    await test.runner.start(test.input('third'));
    const allSessions = expect(test.sessions);
    allSessions.toHaveLength(3);
    const turnStarts = expect(test.reports);
    turnStarts.toContainEqual(expect.objectContaining({
      type: BridgeExample.Started, turnId: 'third',
    }));
  } finally {
    release.resolve();
    await Promise.all([first, second, third]);
    test.close();
  }
}
it('leaves a third private turn unreserved while two turns are preparing', countsHeldPreparation);

async function excludesPrivateWorkspaceArtifacts()
{
  const test = sessionRunnerFixture();
  const snapshot = vi.fn();
  snapshot.mockResolvedValue({ 'private.txt': 'canary' });
  const list = vi.fn();
  list.mockResolvedValue([]);
  Object.assign(test.driver, { artifactSnapshot: snapshot, artifactList: list });
  try {
    await test.runner.start(test.input('first'));
    test.finish();
    function completed()
    {
      const turnReports = expect(test.reports);
      turnReports.toContainEqual(expect.objectContaining({
        type: BridgeExample.Completed, turnId: 'first',
      }));
    }
    await vi.waitFor(completed);
    const snapshotCalls = expect(snapshot);
    snapshotCalls.not.toHaveBeenCalled();
    const listCalls = expect(list);
    listCalls.not.toHaveBeenCalled();
  } finally {
    test.close();
  }
}
it('completes a private turn without reading workspace snapshots or artifacts',
  excludesPrivateWorkspaceArtifacts);

async function isolatesFailedLateStop()
{
  const test = sessionRunnerFixture();
  const lateStart = Promise.withResolvers<{ turn: { id: string } }>();
  const entered = Promise.withResolvers<void>();
  const create = test.driver.privateSession!.bind(test.driver);
  async function privateSession()
  {
    const session = await create();
    if (test.sessions.length !== 1)
      return session;
    function rpc<Method extends keyof CodexRequests>(
      method: Method, params: CodexRequests[Method],
    )
    {
      if (method === SessionExample.StartTurn) {
        entered.resolve();
        return lateStart.promise;
      }
      return session.rpc(method, params);
    }
    return { ...session, rpc };
  }
  test.driver.privateSession = privateSession;
  const starting = test.runner.start(test.input('first'));
  try {
    await entered.promise;
    await test.runner.start(test.input('second'));
    function grant(_thread: string, _conversation: string, token: string)
    {
      if (!token)
        return Promise.reject(new Error('Access removal unavailable'));
      return Promise.resolve();
    }
    test.driver.grant = grant;
    const stop = { turnId: 'first', conversationId: 'first' };
    const interruption = expect(test.runner.interrupt(stop));
    await interruption.rejects.toThrow('Access removal unavailable');
    const earlyClose = expect(test.sessions[0]!.close);
    earlyClose.not.toHaveBeenCalled();
    lateStart.resolve({ turn: { id: 'native-thread-1' } });
    await starting;
    const lateClose = expect(test.sessions[0]!.close);
    lateClose.toHaveBeenCalledTimes(1);
    const unaffectedSession = expect(test.sessions[1]!.close);
    unaffectedSession.not.toHaveBeenCalled();
    const connections = expect(test.disconnected);
    connections.not.toHaveBeenCalled();
    test.finish('thread-2');
    const remainingReports = expect(test.reports);
    remainingReports.toContainEqual(expect.objectContaining({
      type: BridgeExample.Completed, turnId: 'second',
    }));
  } finally {
    test.driver.grant = test.grant;
    lateStart.resolve({ turn: { id: 'native-thread-1' } });
    await starting;
    test.close();
  }
}
it('closes only its private process after a late start reply and failed Stop access removal',
  isolatesFailedLateStop);

async function checksClearanceReceipts(kind: ClearanceCase)
{
  const computer = await fixture();
  try {
    const turn = { type: BridgeExample.Turn, id: 'first', conversationId: 'chat',
      assistantId: 'assistant', executionMode: restrictedExecution, text: 'Hello',
      token: 'initial', expiresAt: Date.now() + 60_000 };
    if (kind === memoryFreeExecution)
      turn.executionMode = memoryFreeExecution;
    const frame = kind === Clearance.Shared ? { ...turn, sharingClass: sharedOnly } : turn;
    computer.send(frame);
    function started()
    {
      const starts = expect(computer.calls);
      starts.toContain('turn/start:thread-1');
    }
    await vi.waitFor(started);
    const stop = { type: BridgeExample.Stop, turnId: 'first', conversationId: 'chat', threadId: 'thread-1' };
    computer.send(stop);
    await computer.flush();
    function interrupted()
    {
      const interrupts = expect(computer.calls);
      interrupts.toContain('turn/interrupt:thread-1');
    }
    await vi.waitFor(interrupted);
    await computer.flush();
    function isClearance(value: JsonObject)
    {
      return value['type'] === BridgeExample.Cleared;
    }
    const receipts = computer.frames.filter(isClearance);
    if (kind === Clearance.Personal) {
      const cleared = expect(receipts);
      cleared.toEqual([{ type: BridgeExample.Cleared,
        turnId: 'first', conversationId: 'chat', threadId: 'thread-1' }]);
    } else {
      const retained = expect(receipts);
      retained.toEqual([]);
    }
  } finally {
    await computer.close();
  }
}
it.each([Clearance.Personal, memoryFreeExecution, Clearance.Shared] as const)(
  'sends personal output clearance only for a personal Stop (%s)', checksClearanceReceipts);

async function removesStoppedPrivateAccessOnce()
{
  const test = sessionRunnerFixture();
  try {
    await test.runner.start(test.input('first'));
    test.grant.mockClear();
    await test.runner.interrupt({ turnId: 'first', conversationId: 'first' });
    const firstRemoval = expect(test.grant);
    firstRemoval.toHaveBeenCalledTimes(1);
    test.finish();
    const afterRelease = expect(test.grant);
    afterRelease.toHaveBeenCalledTimes(1);
  } finally {
    test.close();
  }
}
it('does not remove a completed private Stop grant again at terminal release',
  removesStoppedPrivateAccessOnce);

async function filtersPrivateCommandReports(executionMode: Execution)
{
  const test = sessionRunnerFixture();
  try {
    await test.runner.start(test.input('first', executionMode));
    const item = { id: 'command', type: SessionExample.CommandItem,
      command: printDirectory, exitCode: 0, status: SessionExample.Completed };
    test.runner.complete({ method: SessionExample.ItemFinished, params: { threadId: 'thread-1', item } });
    if (executionMode === restrictedExecution)
      test.finish();
    function commandOutcome()
    {
      if (executionMode === memoryFreeExecution) {
        const workspaceReports = expect(test.reports);
        workspaceReports.toContainEqual(expect.objectContaining({
          type: BridgeExample.CommandRan, turnId: 'first', exitCode: 0,
        }));
      } else {
        const restrictedReports = expect(test.reports);
        restrictedReports.toContainEqual(expect.objectContaining({
          type: BridgeExample.Failed, turnId: 'first', reason: FailureExample.RestrictedTool,
        }));
        function isCommand(report: (typeof test.reports)[number])
        {
          return report.type === BridgeExample.CommandRan;
        }
        const savedCommands = expect(test.reports.filter(isCommand));
        savedCommands.toEqual([]);
      }
    }
    await vi.waitFor(commandOutcome);
  } finally {
    test.close();
  }
}
it.each([restrictedExecution, memoryFreeExecution] as const)(
  'reports commands only for a turn with local tools enabled (%s)', filtersPrivateCommandReports);
