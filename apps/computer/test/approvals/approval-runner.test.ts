import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { assert, expect, it, vi } from 'vitest';
import type { Turn } from '../../src/turns/input/turn-frame.types.ts';
import type { TurnSignal } from '../../src/turns/active/runner.types.ts';
import { memoryFreeExecution } from '../support/bridge-examples.ts';
import { turnRunner } from '../../src/turns/turn-runner.ts';
import type { TurnDriver } from '../../src/turns/driver/turn-driver.types.ts';
import { reportJournal } from '../../src/reports/report-journal.ts';
import type { BridgeReport } from '../../src/reports/report-journal.types.ts';

const chatTurn = 'chat_turn';
const waitingForApproval = 'approval_waiting';
const completedTurn = 'completed';
const approvalId = 'a'.repeat(64);

async function renewsAndStops()
{
  const directory = mkdtempSync(`${tmpdir()}/approval-runner-`);
  const operations: string[] = [];
  const reports: BridgeReport[] = [];
  function rpc(method: string)
  {
    operations.push(method);
    return Promise.resolve({ thread: { id: 'thread' }, turn: { id: 'codex-turn' } });
  }
  function grant()
  {
    operations.push('grant');
    return Promise.resolve();
  }
  function credential()
  {
    return { value: 'computer', expiresAt: Date.now() + 60_000 };
  }
  function endHolds()
  {
    operations.push('endHolds');
  }
  const driver: TurnDriver = { rpc, grant, credential, journal: `${directory}/reports` };
  const journal = reportJournal(driver);
  let renewAck = true;
  function send(report: BridgeReport)
  {
    reports.push(report);
    function acknowledge()
    {
      runner.acknowledge(report.sequence, { token: 'fresh', expiresAt: Date.now() + 60_000 });
    }
    if (renewAck)
      queueMicrotask(acknowledge);
  }
  function close()
  {
  }
  const signal = vi.fn<(frame: TurnSignal) => void>();
  const controls = { signal, approvals: { endThread: endHolds } };
  const runner = turnRunner(driver, journal, send, close, controls);
  try {
    const turn: Turn = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
      executionMode: memoryFreeExecution, text: 'Use tool', token: 'initial',
      expiresAt: Date.now() + 60_000, taskKind: chatTurn, omittedAttachments: 0 };
    await runner.start(turn);
    assert.strictEqual(runner.approvalWaiting('other', approvalId), false);
    assert.strictEqual(runner.approvalWaiting('thread', approvalId), true);
    const calls = expect(signal);
    calls.toHaveBeenCalledWith({ type: waitingForApproval, approvalId,
      conversationId: 'chat', turnId: 'turn' });
    await Promise.all([runner.renew('thread'), runner.renew('thread')]);
    assert.lengthOf(reports, 2);
    assert.deepEqual(reports[1], reports[0]);
    assert.strictEqual(operations.at(-1), 'grant');
    renewAck = false;
    vi.useFakeTimers();
    const unavailable = runner.renew('thread');
    const renewal = expect(unavailable);
    const refused = renewal.rejects.toThrow('No new turn pass');
    await vi.advanceTimersByTimeAsync(10_001);
    await refused;
    vi.useRealTimers();
    await runner.interrupt({ turnId: 'turn', conversationId: 'chat' });
    assert.deepEqual(operations.slice(-2), ['endHolds', 'turn/interrupt']);
    const expired = expect(runner.renew('thread'));
    await expired.rejects.toThrow('Turn ended');
    runner.complete({ method: 'turn/completed', params: { threadId: 'thread',
      turn: { status: completedTurn } } });
    assert.deepEqual(operations.slice(-2), ['endHolds', 'grant']);
  } finally {
    vi.useRealTimers();
    rmSync(directory, { recursive: true, force: true });
  }
}
it('renews the same start, times out missing tokens, and releases holds before Stop and release',
  renewsAndStops);
