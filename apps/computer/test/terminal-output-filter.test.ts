import { terminalOutputFilter, maskTerminalOutput } from '../src/terminal-output-filter.ts';
import { expect, it, vi } from 'vitest';
import { terminalMirror, type TerminalSnapshot } from '../src/terminal-mirror.ts';
import { executorOutput } from '../src/executor-output.ts';
import { parseTurn } from '../src/turn-frame.ts';

const sessionSecret = 'dummy-session-value-with-no-key-shape';
const secretEnvironment = { SESSION_SECRET: sessionSecret };
const examples = [
  ['OpenAI', `sk-proj-${'aB7'.repeat(20)}`],
  ['Anthropic', `sk-ant-api03-${'cD9'.repeat(20)}`],
  ['Google', `AIza${'eF1'.repeat(12)}`],
  ['GitHub', `ghp_${'gH2'.repeat(12)}`],
  ['GitHub fine-grained', `github_pat_${'jK3'.repeat(24)}`],
  ['AWS', `AKIA${'M4'.repeat(8)}`],
  ['Slack', `xoxb-${'5'.repeat(12)}-${'6'.repeat(12)}-${'n'.repeat(24)}`],
  ['Stripe', `sk_live_${'pQ8'.repeat(8)}`],
  ['bearer', 'Bearer dummy-bearer-value'],
  ['JWT', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkdW1teSJ9.ZHVtbXktc2lnbmF0dXJl'],
  ['private key', '-----BEGIN RSA PRIVATE KEY-----\ndummy-private-content\n-----END RSA PRIVATE KEY-----'],
  ['session environment', sessionSecret],
];

function fixture() {
  const frames: string[] = [];
  function publish(snapshot: TerminalSnapshot) {
    frames.push(JSON.stringify(snapshot));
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
  function command(method: string, aggregatedOutput?: string) {
    const item = { id: 'command', type: 'commandExecution', command: 'echo dummy', aggregatedOutput };
    notify(method, { item });
  }
  return { frames, notify, command };
}

function hidesSecretsOnEveryTerminalPath(_kind: string, secret: string) {
  vi.stubEnv('SESSION_SECRET', sessionSecret);
  const stderr = vi.spyOn(process.stderr, 'write');
  const stdout = vi.spyOn(process.stdout, 'write');
  stderr.mockReturnValue(true);
  stdout.mockReturnValue(true);
  try {
    const test = fixture();
    test.command('item/started');
    for (const character of `${secret}\nordinary output\n`) {
      const params = { itemId: 'command', delta: character };
      test.notify('item/commandExecution/outputDelta', params);
    }
    const params = { itemId: 'command', output: `${secret}\nordinary output\n` };
    test.notify('item/commandExecution/outputSnapshot', params);
    test.command('item/completed', `${secret}\nordinary output\n`);
    for (const frame of test.frames) {
      expect(frame).not.toContain(secret);
      expect(frame).not.toContain('dummy-private-content');
    }
    expect(test.frames.at(-1)).toContain('[hidden]');
    expect(test.frames.at(-1)).toContain('ordinary output');
    expect(JSON.stringify(stderr.mock.calls)).not.toContain(secret);
    expect(JSON.stringify(stdout.mock.calls)).not.toContain(secret);
  } finally {
    stderr.mockRestore();
    stdout.mockRestore();
    vi.unstubAllEnvs();
  }
}
it.each(examples)('hides %s in every published desktop frame and keeps it out of logs',
  hidesSecretsOnEveryTerminalPath);

function hidesExecutorSecretsBeforePublishing() {
  vi.stubEnv('SESSION_SECRET', sessionSecret);
  const frames: string[] = [];
  function publish(batch: unknown) {
    frames.push(JSON.stringify(batch));
  }
  const observer = executorOutput(publish);
  const owner = Symbol();
  const metadata = { threadId: 'thread', toolCallId: 'command' };
  const params = { processId: 'process', metadata, env: secretEnvironment };
  const request = { method: 'process/start', params };
  observer.request(owner, request);
  let seq = 0;
  try {
    for (const [, secret] of examples) {
      for (const stream of ['stdout', 'stderr']) {
        for (const character of `${secret}\n`) {
          const chunk = Buffer.from(character).toString('base64');
          const params = { processId: 'process', stream, seq: ++seq, chunk };
          const message = { method: 'process/output', params };
          observer.response(owner, JSON.stringify(message));
        }
      }
    }
    for (const frame of frames) {
      for (const [, secret] of examples) {
        expect(frame).not.toContain(secret);
      }
      expect(frame).not.toContain('dummy-private-content');
    }
    expect(frames.at(-1)).toContain('[hidden]');
  } finally {
    vi.unstubAllEnvs();
  }
}
it('filters split stdout and stderr before the supervisor publishes output',
  hidesExecutorSecretsBeforePublishing);

function flushesAnUnterminatedLineOnCompletion() {
  const test = fixture();
  test.command('item/started');
  const params = { itemId: 'command', delta: 'ordinary output without a newline' };
  test.notify('item/commandExecution/outputDelta', params);
  expect(test.frames.at(-1)).not.toContain(params.delta);
  test.command('item/completed');
  expect(test.frames.at(-1)).toContain(params.delta);
}
it('checks and shows an unfinished ordinary line when its command completes',
  flushesAnUnterminatedLineOnCompletion);

function keepsOrdinaryOutputUnchanged() {
  const text = 'Hello, world!\n£2.50 • 😀\n<script>literal output</script>\tready\n'
    + 'mask-terminal-long-file-name\nlast line';
  expect(maskTerminalOutput(text, {})).toBe(text);
}
it('keeps ordinary output and Unicode unchanged', keepsOrdinaryOutputUnchanged);

function masksExactEnvironmentValues() {
  const environment = { API_KEY: 'literal.*[value]', DATABASE_PASSWORD: 'short',
    SESSION_SECRET: 'first private line\nsecond private line', EMPTY_TOKEN: '', HOME: 'ordinary' };
  const text = 'literal.*[value] short\nfirst private line\nsecond private line\nordinary';
  expect(maskTerminalOutput(text, environment)).toBe('[hidden] [hidden]\n[hidden]\n[hidden]\nordinary');
}
it('matches secret environment values literally, including short and multiline values',
  masksExactEnvironmentValues);

function hidesUnsafeLines() {
  const text = `${'a'.repeat(5000)}\nnull\0binary\ninvalid\ufffdbytes\nnormal\n`;
  expect(maskTerminalOutput(text, {})).toBe(
    '[Long line hidden]\n[Binary output hidden]\n[Binary output hidden]\nnormal\n');
}
it('replaces very long and binary lines while keeping the next ordinary line', hidesUnsafeLines);

function holdsSplitPrivateKeyAfterLongOutput() {
  const filter = terminalOutputFilter({});
  let output = filter.append('a'.repeat(5000));
  output += filter.append('-----BEGIN RSA PRI');
  output += filter.append('VATE KEY-----\nprivate material\n-----END RSA PRIVATE KEY-----\nnormal\n');
  expect(output).not.toContain('private material');
  expect(output).toContain('normal');
}
it('keeps a private-key block hidden when its opening follows a very long line',
  holdsSplitPrivateKeyAfterLongOutput);

function separatesOutputStreams() {
  const frames: string[] = [];
  function publish(batch: unknown) {
    frames.push(JSON.stringify(batch));
  }
  const observer = executorOutput(publish);
  const owner = Symbol();
  const metadata = { threadId: 'thread', toolCallId: 'command' };
  const params = { processId: 'process', metadata };
  observer.request(owner, { method: 'process/start', params });
  const chunks = [
    ['stdout', 'Bearer dummy-'], ['stderr', 'normal error\n'], ['stdout', 'bearer-value\n'],
  ];
  for (const [index, [stream, text]] of chunks.entries()) {
    const chunk = Buffer.from(text!).toString('base64');
    const params = { processId: 'process', stream, seq: index, chunk };
    observer.response(owner, JSON.stringify({ method: 'process/output', params }));
  }
  expect(frames.at(-1)).toContain('normal error');
  for (const frame of frames) {
    expect(frame).not.toContain('dummy-');
    expect(frame).not.toContain('bearer-value');
  }
}
it('keeps stdout and stderr separate while checking unfinished secret lines', separatesOutputStreams);

function checksPatternsBeforeReplacingEnvironmentValues() {
  const environment = { SESSION_SECRET: 'Bearer' };
  expect(maskTerminalOutput('Bearer dummy-bearer-value\n', environment)).toBe('[hidden]\n');
}
it('keeps an environment value from breaking recognition of a whole token',
  checksPatternsBeforeReplacingEnvironmentValues);
