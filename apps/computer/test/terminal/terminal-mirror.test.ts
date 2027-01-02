import { expect, it, vi } from 'vitest';
import { terminalMirror } from '../../src/terminal/output/terminal-mirror.ts';
import type { TerminalSnapshot } from '../../src/terminal/output/history/terminal-snapshot.types.ts';
import { parseTurn } from '../../src/turns/input/turn-frame.ts';

function fixture() {
  let snapshot: TerminalSnapshot = { commands: [], idle: true };
  function publish(value: TerminalSnapshot) {
    snapshot = structuredClone(value);
  }
  const mirror = terminalMirror(publish);
  const frame = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Run a command', token: 'fixture', expiresAt: Date.now() + 60_000,
    executionMode: 'memory_free' };
  const input = parseTurn(frame);
  function notify(method: string, params: Record<string, unknown>) {
    const event = { method, params };
    mirror.notification(input, event);
  }
  function command(method: string, extra: Record<string, unknown> = {}) {
    const item = { id: 'command', type: 'commandExecution',
      command: 'git status --password PRIVATE_ARGUMENT', ...extra };
    const params = { item };
    notify(method, params);
  }
  function current() {
    return snapshot;
  }
  return { mirror, notify, command, current, input };
}

async function showsMaskedCommandAndLiveOutput() {
  const test = fixture();
  expect(test.current()).toEqual({ commands: [], idle: true });
  test.command('item/started');
  function masked() {
    expect(test.current().commands[0]?.command).toBe('git status ••• •••');
  }
  await vi.waitFor(masked);
  expect(test.current().idle).toBe(false);
  const firstOutput = { itemId: 'command', delta: 'first\n' };
  test.notify('item/commandExecution/outputDelta', firstOutput);
  expect(test.current().commands[0]?.output).toBe('first\n');
  const lastOutput = { itemId: 'command', delta: 'last\n' };
  test.notify('item/commandExecution/outputDelta', lastOutput);
  const completedCommand = { exitCode: 7, durationMs: 1250,
    aggregatedOutput: 'first\nlast\n' };
  test.command('item/completed', completedCommand);
  expect(test.current().commands[0]).toMatchObject({ output: 'first\nlast\n',
    result: 'Exit 7 · 1250 ms' });
  expect(test.current().idle).toBe(true);
  expect(JSON.stringify(test.current())).not.toContain('PRIVATE_ARGUMENT');
}
it('shows a masked running command, live output, exit code and duration, then idle',
  showsMaskedCommandAndLiveOutput);

async function usesSafeActivityLabel() {
  const test = fixture();
  const unsupportedCommand = { command: 'echo PRIVATE_ARGUMENT | cat' };
  test.command('item/started', unsupportedCommand);
  function safeLabel() {
    expect(test.current().commands[0]?.command).toBe('Ran a command');
  }
  await vi.waitFor(safeLabel);
  expect(JSON.stringify(test.current())).not.toContain('PRIVATE_ARGUMENT');
}
it('uses the Activity label for unsupported command shapes', usesSafeActivityLabel);

function boundsPlainOutput() {
  const test = fixture();
  test.command('item/started');
  const delta = `${'a'.repeat(20_000)}\n<script>literal output</script>\n`;
  const longOutput = { itemId: 'command', delta };
  test.notify('item/commandExecution/outputDelta', longOutput);
  const output = test.current().commands[0]!.output;
  expect(output.length).toBeLessThan(17_000);
  expect(output).toContain('[Long line hidden]');
  expect(output).toContain('<script>literal output</script>');
  for (let index = 0; index < 30; index++) {
    const commandIdentity = { id: `command-${index}` };
    test.command('item/started', commandIdentity);
  }
  expect(test.current().commands.length).toBeLessThanOrEqual(12);
}
it('bounds unsafe lines and commands, and keeps ordinary output as plain text', boundsPlainOutput);

async function clearsFinishedTurn() {
  const test = fixture();
  test.command('item/started');
  test.mirror.end(test.input.id);
  expect(test.current().idle).toBe(true);
  expect(test.current().commands[0]?.result).toMatch(/^Interrupted · [0-9]+ ms$/u);
  const next = { ...test.input, id: 'next-turn' };
  const item = { id: 'next', type: 'commandExecution', command: 'npm test' };
  const params = { item };
  const event = { method: 'item/started', params };
  test.mirror.notification(next, event);
  function nextCommand() {
    expect(test.current().commands).toMatchObject([{ command: 'npm test' }]);
  }
  await vi.waitFor(nextCommand);
  expect(test.current().commands).toHaveLength(1);
  test.mirror.end(test.input.id);
  expect(test.current().idle).toBe(false);
}
it('ends interrupted commands and clears the previous turn on the next command', clearsFinishedTurn);

function keepsWholeUnicodeCharacters() {
  const test = fixture();
  test.command('item/started');
  const tail = `\n${'b\n'.repeat(8191)}`;
  const delta = `${'a\n'.repeat(1000)}😀${tail}`;
  const unicodeOutput = { itemId: 'command', delta };
  test.notify('item/commandExecution/outputDelta', unicodeOutput);
  expect(test.current().commands[0]?.output).toBe(`[Earlier output omitted]\n😀${tail}`);
}
it('keeps complete Unicode characters when trimming long output', keepsWholeUnicodeCharacters);

function keepsEarlyExecutorOutput() {
  const test = fixture();
  const earlyOutput = { itemId: 'command', output: 'first\n' };
  test.notify('item/commandExecution/outputSnapshot', earlyOutput);
  test.command('item/started');
  expect(test.current().commands[0]?.output).toBe('first\n');
  const fullOutput = { itemId: 'command', output: 'first\nlast\n' };
  test.notify('item/commandExecution/outputSnapshot', fullOutput);
  const repeatedDelta = { itemId: 'command', delta: 'last\n' };
  test.notify('item/commandExecution/outputDelta', repeatedDelta);
  expect(test.current().commands[0]?.output).toBe('first\nlast\n');
  const completedCommand = { exitCode: 0, aggregatedOutput: 'first\nlast\n' };
  test.command('item/completed', completedCommand);
  const lateOutput = { itemId: 'command', output: 'late' };
  test.notify('item/commandExecution/outputSnapshot', lateOutput);
  expect(test.current().commands[0]?.output).toBe('first\nlast\n');
}
it('keeps executor output that arrives before the native command start', keepsEarlyExecutorOutput);

function keepsConcurrentCommands(otherId: string) {
  const test = fixture();
  test.command('item/started');
  const next = { ...test.input, id: 'other-turn' };
  const item = { id: otherId, type: 'commandExecution', command: 'npm test' };
  const startParams = { item };
  const started = { method: 'item/started', params: startParams };
  test.mirror.notification(next, started);
  const completedCommand = { exitCode: 0, aggregatedOutput: 'Older command finished' };
  test.command('item/completed', completedCommand);
  expect(test.current().idle).toBe(false);
  expect(test.current().commands).toMatchObject([
    { id: 'command' },
    { id: otherId, result: 'Running' },
  ]);
  expect(test.current().commands[0]?.result).toContain('Exit 0');
  test.mirror.end(test.input.id);
  expect(test.current().idle).toBe(false);
  const params = { itemId: otherId, output: 'Other chat output' };
  const output = { method: 'item/commandExecution/outputSnapshot', params };
  test.mirror.notification(next, output);
  expect(test.current().commands[1]?.output).toBe('Other chat output');
  test.mirror.end(next.id);
  expect(test.current().idle).toBe(true);
}
it.each(['command', 'other-command'])(
  'keeps another chat running when an older command finishes: %s', keepsConcurrentCommands);

function matchesOutputToConcurrentTurn(method: string) {
  const test = fixture();
  test.command('item/started');
  const otherTurn = { ...test.input, id: 'other-turn' };
  const item = { id: 'command', type: 'commandExecution', command: 'npm test' };
  const startParams = { item };
  const startEvent = { method: 'item/started', params: startParams };
  test.mirror.notification(otherTurn, startEvent);
  const params = { itemId: 'command', delta: 'second output\n', output: 'second output\n' };
  const event = { method, params };
  test.mirror.notification(otherTurn, event);
  expect(test.current().commands).toMatchObject([
    { id: 'command', result: 'Running', output: '' },
    { id: 'command', result: 'Running', output: 'second output\n' },
  ]);
  const foreignTurn = { ...test.input, id: 'foreign-turn' };
  const foreignParams = { itemId: 'command', delta: 'foreign output', output: 'foreign output' };
  const foreignEvent = { method, params: foreignParams };
  test.mirror.notification(foreignTurn, foreignEvent);
  expect(test.current().commands).toMatchObject([
    { result: 'Running', output: '' },
    { result: 'Running', output: 'second output\n' },
  ]);
}
it.each(['item/commandExecution/outputDelta', 'item/commandExecution/outputSnapshot'])(
  'matches output to its turn while two commands with the same id run: %s',
  matchesOutputToConcurrentTurn);
