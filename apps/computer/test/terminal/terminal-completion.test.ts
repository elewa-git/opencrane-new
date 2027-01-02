import { expect, it } from 'vitest';
import { executorOutput } from '../../src/terminal/output/executor-output.ts';
import { terminalMirror } from '../../src/terminal/output/terminal-mirror.ts';
import type { TerminalSnapshot } from '../../src/terminal/output/history/terminal-snapshot.types.ts';
import type { ExecutorOutputBatch } from '../../src/terminal/output/history/terminal-output.types.ts';
import { parseTurn } from '../../src/turns/input/turn-frame.ts';

function fixture(source: 'native' | 'executor' = 'native') {
  const frames: TerminalSnapshot[] = [];
  function publish(snapshot: TerminalSnapshot) {
    frames.push(structuredClone(snapshot));
  }
  const mirror = terminalMirror(publish, source);
  const frame = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Run a command', token: 'fixture', expiresAt: Date.now() + 60_000,
    executionMode: 'memory_free' };
  const input = parseTurn(frame);
  function notify(method: string, params: Record<string, unknown>) {
    const event = { method, params };
    mirror.notification(input, event);
  }
  function command(method: string, aggregatedOutput?: string) {
    const item = { id: 'command', type: 'commandExecution', command: 'python3 script.py',
      exitCode: 0, aggregatedOutput };
    const params = { item };
    notify(method, params);
  }
  function current() {
    return frames.at(-1)?.commands[0];
  }
  return { frames, notify, command, current };
}

function keepsNativeFilterStateOnCompletion() {
  const test = fixture();
  test.command('item/started');
  const delta = { itemId: 'command',
    delta: '-----BEGIN PRIVATE KEY-----\ndummy-private-body\n' };
  test.notify('item/commandExecution/outputDelta', delta);
  test.command('item/completed', 'dummy-private-body\n');
  for (const snapshot of test.frames) {
    expect(JSON.stringify(snapshot)).not.toContain('dummy-private-body');
  }
  expect(test.current()?.output).toContain('[hidden]');
}
it('keeps native private-key state when completion has lost the opening marker',
  keepsNativeFilterStateOnCompletion);

function keepsDelayedExecutorSecretsHidden(completionFirst: boolean) {
  const test = fixture('executor');
  const secret = 'dummy-command-environment-value';
  const batches: ExecutorOutputBatch[] = [];
  function publish(batch: ExecutorOutputBatch) {
    batches.push(structuredClone(batch));
  }
  const environment = {};
  const observer = executorOutput(publish, environment);
  const owner = Symbol();
  const metadata = { threadId: 'thread', toolCallId: 'command' };
  const env = { SESSION_SECRET: secret };
  const params = { processId: 'process', metadata, env };
  const request = { method: 'process/start', params };
  observer.request(owner, request);
  test.command('item/started');
  const text = `${secret}\n-----BEGIN PRIVATE KEY-----\ndummy-private-body\n`;
  const delta = { itemId: 'command', delta: text };
  test.notify('item/commandExecution/outputDelta', delta);
  const bytes = Buffer.from(text + '-----END PRIVATE KEY-----\nordinary final line');
  const output = { processId: 'process', seq: 1, stream: 'stdout', chunk: bytes.toString('base64') };
  const response = { method: 'process/output', params: output };
  observer.response(owner, JSON.stringify(response));
  const closed = { method: 'process/closed', params: { processId: 'process', seq: 2 } };
  observer.response(owner, JSON.stringify(closed));
  if (completionFirst) {
    test.command('item/completed', `${secret}\ndummy-private-body\n`);
    expect(test.current()?.output).not.toContain(secret);
    expect(test.current()?.output).not.toContain('dummy-private-body');
  }
  for (const batch of batches) {
    for (const snapshot of batch.outputs) {
      test.notify('item/commandExecution/outputSnapshot', snapshot);
    }
  }
  if (!completionFirst) {
    test.command('item/completed', `${secret}\ndummy-private-body\n`);
  }
  for (const snapshot of test.frames) {
    const text = JSON.stringify(snapshot);
    expect(text).not.toContain(secret);
    expect(text).not.toContain('dummy-private-body');
  }
  expect(test.current()?.output).toContain('[hidden]');
  expect(test.current()?.output).toContain('ordinary final line');
  expect(test.current()?.result).toContain('Exit 0');
}
it.each([true, false])('uses checked executor output across completion ordering: %s',
  keepsDelayedExecutorSecretsHidden);
