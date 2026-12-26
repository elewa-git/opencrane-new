import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { vi } from 'vitest';
import { reportJournal } from '../../../src/reports/report-journal.ts';
import type { BridgeReport } from '../../../src/reports/report-journal.types.ts';
import { parseTurn } from '../../../src/turns/input/turn-frame.ts';
import { turnRunner } from '../../../src/turns/turn-runner.ts';
import type { TurnDriver } from '../../../src/turns/driver/turn-driver.types.ts';

export function sessionRunnerFixture() {
  const directory = mkdtempSync(`${tmpdir()}/session-outcomes-`);
  const reports: BridgeReport[] = [];
  const sessions: { close: ReturnType<typeof vi.fn>; rpc: typeof rpc }[] = [];
  let nextThread = 0;
  function rpc(method: string, params: Record<string, unknown>) {
    if (method === 'thread/start') {
      const started = { thread: { id: `thread-${++nextThread}`,
        ephemeral: true, path: null } };
      return Promise.resolve(started);
    }
    const turn = { turn: { id: `native-${String(params['threadId'])}` } };
    return Promise.resolve(turn);
  }
  // Keep the session's close signal pending while the test drives the runner.
  function keepOpen() {}
  const lifetime = new Promise<void>(keepOpen);
  function privateSession() {
    const session = { rpc, close: vi.fn(), closed: lifetime };
    sessions.push(session);
    return Promise.resolve(session);
  }
  const grant = vi.fn();
  grant.mockResolvedValue(undefined);
  function credential() {
    return { value: 'fixture', expiresAt: Date.now() + 60_000 };
  }
  const driver: TurnDriver = { rpc, grant, privateSession, credential,
    journal: `${directory}/reports` };
  const journal = reportJournal(driver);
  const disconnected = vi.fn();
  function send(report: BridgeReport) {
    reports.push(report);
    function acknowledge() {
      const grant = { token: 'fixture', expiresAt: Date.now() + 60_000 };
      runner.acknowledge(report.sequence, grant);
    }
    if (report.type === 'agent.turn_started') {
      queueMicrotask(acknowledge);
    }
  }
  const runner = turnRunner(driver, journal, send, disconnected);
  function input(id: string, executionMode = 'restricted') {
    const turn = { id, conversationId: id, assistantId: 'assistant', executionMode,
      text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 };
    return parseTurn(turn);
  }
  function finish(threadId = 'thread-1') {
    const completion = { method: 'turn/completed', params: {
      threadId, turn: { id: `native-${threadId}`, status: 'completed' },
    } };
    runner.complete(completion);
  }
  function close() {
    runner.connectionLost();
    const removeOptions = { recursive: true, force: true };
    rmSync(directory, removeOptions);
  }
  return { runner, driver, journal, reports, sessions, grant, disconnected, input, finish, close };
}
