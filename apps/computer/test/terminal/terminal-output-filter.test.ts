import { terminalOutputFilter, maskTerminalOutput } from '../../src/terminal/output/terminal-output-filter.ts';
import { expect, it, vi } from 'vitest';
import { terminalMirror } from '../../src/terminal/output/terminal-mirror.ts';
import type { TerminalSnapshot } from '../../src/terminal/output/history/terminal-snapshot.types.ts';
import { executorOutput } from '../../src/terminal/output/executor-output.ts';
import { parseTurn } from '../../src/turns/input/turn-frame.ts';

const emptyEnvironment = {};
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
    const params = { item };
    notify(method, params);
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
          const bytes = Buffer.from(character);
          const chunk = bytes.toString('base64');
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
  expect(maskTerminalOutput(text, emptyEnvironment)).toBe(text);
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
  expect(maskTerminalOutput(text, emptyEnvironment)).toBe(
    '[Long line hidden]\n[Binary output hidden]\n[Binary output hidden]\nnormal\n');
}
it('replaces very long and binary lines while keeping the next ordinary line', hidesUnsafeLines);

function holdsSplitPrivateKeyAfterLongOutput() {
  const filter = terminalOutputFilter(emptyEnvironment);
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
  const request = { method: 'process/start', params };
  observer.request(owner, request);
  const chunks = [
    ['stdout', 'Bearer dummy-'], ['stderr', 'normal error\n'], ['stdout', 'bearer-value\n'],
  ];
  for (const [index, [stream, text]] of chunks.entries()) {
    const bytes = Buffer.from(text!);
    const chunk = bytes.toString('base64');
    const params = { processId: 'process', stream, seq: index, chunk };
    const response = { method: 'process/output', params };
    observer.response(owner, JSON.stringify(response));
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

function hidesLiteralSessionAssignments() {
  const test = fixture();
  const item = { id: 'command', type: 'commandExecution',
    command: `SESSION_SECRET=${sessionSecret} python3 -c 'print a dummy session value'` };
  const started = { item };
  test.notify('item/started', started);
  const params = { itemId: 'command', delta: `${sessionSecret}\n` };
  test.notify('item/commandExecution/outputDelta', params);
  const completed = { ...item, aggregatedOutput: `${sessionSecret}\n` };
  const finished = { item: completed };
  test.notify('item/completed', finished);
  for (const frame of test.frames) {
    expect(frame).not.toContain(sessionSecret);
  }
  expect(test.frames.at(-1)).toContain('[hidden]');
}
it('uses the session secret assigned in a command for both live and completed output',
  hidesLiteralSessionAssignments);

function hidesAssignedExecutorEnvironment() {
  let latest = '';
  function publish(batch: unknown) {
    latest = JSON.stringify(batch);
  }
  const observer = executorOutput(publish);
  const owner = Symbol();
  const metadata = { threadId: 'thread', toolCallId: 'command' };
  const argv = ['/bin/bash', '-lc', `SESSION_SECRET='${sessionSecret}' python3 script.py`];
  const params = { processId: 'process', metadata, argv };
  const request = { method: 'process/start', params };
  observer.request(owner, request);
  const bytes = Buffer.from(`${sessionSecret}\n`);
  const chunk = bytes.toString('base64');
  const output = { processId: 'process', stream: 'stdout', seq: 1, chunk };
  const response = { method: 'process/output', params: output };
  observer.response(owner, JSON.stringify(response));
  expect(latest).not.toContain(sessionSecret);
  expect(latest).toContain('[hidden]');
}
it('uses literal session assignments before the executor publishes its output',
  hidesAssignedExecutorEnvironment);

function hidesAssignedValuesInSnapshots(early: boolean) {
  const test = fixture();
  const item = { id: 'command', type: 'commandExecution',
    command: `SESSION_SECRET="${sessionSecret}" python3 script.py` };
  const params = { itemId: 'command', output: `${sessionSecret}\n` };
  if (early) {
    test.notify('item/commandExecution/outputSnapshot', params);
  }
  const started = { item };
  test.notify('item/started', started);
  if (!early) {
    test.notify('item/commandExecution/outputSnapshot', params);
  }
  for (const frame of test.frames) {
    expect(frame).not.toContain(sessionSecret);
  }
  expect(test.frames.at(-1)).toContain('[hidden]');
}
it.each([true, false])('hides a literal session value in an executor snapshot (early: %s)',
  hidesAssignedValuesInSnapshots);

function keepsFilteredExecutorOutputOnCompletion() {
  const test = fixture();
  test.command('item/started');
  const params = { itemId: 'command', output: '[hidden]\nordinary output\n' };
  test.notify('item/commandExecution/outputSnapshot', params);
  test.command('item/completed', 'dummy-private-content\n-----END PRIVATE KEY-----\n');
  expect(test.frames.at(-1)).not.toContain('dummy-private-content');
  expect(test.frames.at(-1)).toContain('ordinary output');
}
it('keeps checked executor output when native final output has lost a private-key header',
  keepsFilteredExecutorOutputOnCompletion);

function checksFinalExecutorLine() {
  let latest = '';
  function publish(batch: unknown) {
    latest = JSON.stringify(batch);
  }
  const observer = executorOutput(publish);
  const owner = Symbol();
  const metadata = { threadId: 'thread', toolCallId: 'command' };
  const params = { processId: 'process', metadata };
  const request = { method: 'process/start', params };
  observer.request(owner, request);
  const bytes = Buffer.from('normal final line');
  const chunk = bytes.toString('base64');
  const output = { processId: 'process', stream: 'stdout', seq: 1, chunk };
  const response = { method: 'process/output', params: output };
  observer.response(owner, JSON.stringify(response));
  expect(latest).not.toContain('normal final line');
  const finished = { method: 'process/closed', params: { processId: 'process', seq: 2 } };
  observer.response(owner, JSON.stringify(finished));
  expect(latest).toContain('normal final line');
}
it('checks an unterminated executor line before publishing the closed process', checksFinalExecutorLine);

function ignoresExecutorRepliesWithoutOutput() {
  function publish() {
    throw new Error('Protocol replies must not publish terminal output');
  }
  const observer = executorOutput(publish);
  const reply = { id: 1, result: { processId: 'process' } };
  observer.response(Symbol(), JSON.stringify(reply));
}
it('ignores ordinary executor RPC replies before reading output parameters',
  ignoresExecutorRepliesWithoutOutput);

function masksWholeTokensBeforeTheirParts() {
  const provider = `sk-proj-${'aB7'.repeat(20)}`;
  const bearer = `Bearer ${provider}/private-suffix`;
  const signed = `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkdW1teSJ9.${provider}`;
  const text = `${bearer}\n${signed}\n`;
  expect(maskTerminalOutput(text, emptyEnvironment)).toBe('[hidden]\n[hidden]\n');
}
it('masks a whole bearer token or JWT before matching a provider-key prefix inside it',
  masksWholeTokensBeforeTheirParts);

function hidesSecretsBrokenByControlCharacters(separator: string) {
  const filter = terminalOutputFilter(secretEnvironment);
  const beginning = sessionSecret.slice(0, 12);
  const ending = sessionSecret.slice(12);
  expect(filter.append(beginning)).toBe('');
  const output = filter.append(`${separator}${ending}\nordinary output\n`);
  expect(output).not.toContain(beginning);
  expect(output).not.toContain(ending);
  expect(output).toContain('ordinary output\n');
  if (separator === '') {
    expect(output).toBe('[hidden]\nordinary output\n');
  } else {
    expect(output).toBe('[Binary output hidden]\nordinary output\n');
  }
}
it.each(['', '\u001b[31m', '\r'])(
  'hides a chunk-split secret with control text %j and releases the next line',
  hidesSecretsBrokenByControlCharacters);

function keepsPrivateKeyClosingLineHidden() {
  const filter = terminalOutputFilter(emptyEnvironment);
  const first = filter.append('-----BEGIN PRIVATE KEY-----\nprivate material\n');
  const last = filter.append('-----END PRIVATE KEY----- private closing text\nordinary\n');
  expect(first).toBe('[hidden]\n[hidden]\n');
  expect(last).toBe('[hidden]\nordinary\n');
}
it('hides the whole closing line after a private-key block ends', keepsPrivateKeyClosingLineHidden);

function checksSecretsAtEndOfStream() {
  const test = fixture();
  test.command('item/started');
  const params = { itemId: 'command', delta: `Bearer dummy-final-secret` };
  test.notify('item/commandExecution/outputDelta', params);
  test.command('item/completed');
  for (const frame of test.frames) {
    expect(frame).not.toContain('dummy-final-secret');
  }
  expect(test.frames.at(-1)).toContain('[hidden]');
}
it('masks an unfinished secret when the native command closes', checksSecretsAtEndOfStream);

function refusesRawOutputWhenFilteringThrows() {
  vi.stubEnv('SESSION_SECRET', sessionSecret);
  const test = fixture();
  test.command('item/started');
  const previousFrames = test.frames.length;
  const failure = new Error('Synthetic filter failure');
  function failFilter(): never {
    throw failure;
  }
  const matches = vi.spyOn(String.prototype, 'matchAll');
  matches.mockImplementationOnce(failFilter);
  const params = { itemId: 'command', delta: `${sessionSecret}\n` };
  function sendOutput() {
    test.notify('item/commandExecution/outputDelta', params);
  }
  try {
    expect(sendOutput).toThrow(failure);
    expect(test.frames).toHaveLength(previousFrames);
    for (const frame of test.frames) {
      expect(frame).not.toContain(sessionSecret);
    }
  } finally {
    matches.mockRestore();
    vi.unstubAllEnvs();
  }
}
it('does not publish a raw fallback when the output filter throws',
  refusesRawOutputWhenFilteringThrows);

function keepsShortSecretValuesBounded(secret: string) {
  const environment = { SESSION_SECRET: secret };
  const ordinary = 'ordinary output\n';
  expect(maskTerminalOutput(ordinary, environment)).toBe(ordinary);
  const filtered = maskTerminalOutput(`${secret}\n${ordinary}`, environment);
  expect(filtered.length).toBeLessThan(100);
  expect(filtered).toContain(ordinary);
  if (secret) {
    expect(filtered).toBe(`[hidden]\n${ordinary}`);
  }
}
it.each(['', 'x', 'xy', 'xyz'])(
  'keeps ordinary output readable with an empty or short secret %j', keepsShortSecretValuesBounded);

function refreshesSecretsBeforeEachCommand() {
  const environment: NodeJS.ProcessEnv = {};
  const frames: string[] = [];
  function publish(batch: unknown) {
    frames.push(JSON.stringify(batch));
  }
  const observer = executorOutput(publish, environment);
  const owner = Symbol();
  const secrets = ['new-session-value', 'rotated-session-value'];
  for (const [index, secret] of secrets.entries()) {
    environment['SESSION_SECRET'] = secret;
    const processId = `process-${index}`;
    const metadata = { threadId: 'thread', toolCallId: `command-${index}` };
    const params = { processId, metadata };
    const request = { method: 'process/start', params };
    observer.request(owner, request);
    const bytes = Buffer.from(`${secret}\nordinary output\n`);
    const chunk = bytes.toString('base64');
    const output = { processId, stream: 'stdout', seq: 1, chunk };
    const response = { method: 'process/output', params: output };
    const line = JSON.stringify(response);
    observer.response(owner, line);
  }
  for (const frame of frames) {
    for (const secret of secrets) {
      expect(frame).not.toContain(secret);
    }
  }
  expect(frames.at(-1)).toContain('[hidden]');
  expect(frames.at(-1)).toContain('ordinary output');
}
it('reads newly added and rotated session values before the next command output',
  refreshesSecretsBeforeEachCommand);

function hidesPrivateKeysWithControlText(separator: string) {
  const filter = terminalOutputFilter(emptyEnvironment);
  let output = filter.append(`-----BEGIN RSA PRI${separator}`);
  output += filter.append('VATE KEY-----\nprivate material\n');
  output += filter.append('-----END RSA PRIVATE KEY-----\nordinary output\n');
  expect(output).not.toContain('private material');
  expect(output).toContain('ordinary output\n');
}
it.each(['\u001b[31m', '\r'])(
  'keeps a private-key block hidden when control text %j breaks its opening marker',
  hidesPrivateKeysWithControlText);

function masksCommandEnvironmentChanges() {
  const frames: string[] = [];
  function publish(batch: unknown) {
    frames.push(JSON.stringify(batch));
  }
  const observer = executorOutput(publish, emptyEnvironment);
  const owner = Symbol();
  const values = ['first-command-secret', 'second-command-secret'];
  for (const [index, secret] of values.entries()) {
    const metadata = { threadId: 'thread', toolCallId: `command-${index}` };
    const processId = `process-${index}`;
    const env = { SESSION_SECRET: secret, EMPTY_TOKEN: '', NUMBER_KEY: 42 };
    const params = { processId, metadata, env };
    const request = { method: 'process/start', params };
    observer.request(owner, request);
    const bytes = Buffer.from(`${secret}\nordinary output\n`);
    const chunk = bytes.toString('base64');
    const output = { processId, stream: 'stdout', seq: 1, chunk };
    const response = { method: 'process/output', params: output };
    const line = JSON.stringify(response);
    observer.response(owner, line);
  }
  for (const frame of frames) {
    for (const value of values) {
      expect(frame).not.toContain(value);
    }
  }
  expect(frames.at(-1)).toContain('[hidden]');
  expect(frames.at(-1)).toContain('ordinary output');
}
it('masks new and rotated command environment values without a supervisor environment change',
  masksCommandEnvironmentChanges);

function keepsShortSecretsFromChangingHiddenMarkers() {
  const environment = { EMPTY_TOKEN: '', LETTER_KEY: 'e', TINY_SECRET: 'out', SPACE_TOKEN: ' ' };
  const provider = `sk-proj-${'aB7'.repeat(20)}`;
  const text = `Bearer ${provider}/private-suffix\nsafe-output\ne\n`;
  const filtered = maskTerminalOutput(text, environment);
  expect(filtered).toBe('[hidden]\nsaf[hidden]-[hidden]put\n[hidden]\n');
  expect(filtered.length).toBeLessThan(100);
}
it('keeps empty and short values from corrupting hidden markers or hiding every character',
  keepsShortSecretsFromChangingHiddenMarkers);

function filtersReplayBeforeTrimmingPrivateBlockHeader() {
  const test = fixture();
  const contents = 'private material\n'.repeat(2000);
  const output = `-----BEGIN PRIVATE KEY-----\n${contents}-----END PRIVATE KEY-----\nordinary\n`;
  const params = { itemId: 'command', output };
  test.notify('item/commandExecution/outputSnapshot', params);
  test.command('item/started');
  test.notify('item/commandExecution/outputSnapshot', params);
  test.command('item/completed');
  for (const frame of test.frames) {
    expect(frame).not.toContain('private material');
    expect(frame).not.toContain('PRIVATE KEY');
  }
  expect(test.frames.at(-1)).toContain('[hidden]');
  expect(test.frames.at(-1)).toContain('ordinary');
}
it('filters cached and completed scrollback before trimming away a private-key header',
  filtersReplayBeforeTrimmingPrivateBlockHeader);

function masksLiteralValuesContainingHiddenMarker() {
  const environment = { SESSION_SECRET: 'before[hidden]after' };
  const text = `${environment.SESSION_SECRET}\nordinary output\n`;
  expect(maskTerminalOutput(text, environment)).toBe('[hidden]\nordinary output\n');
}
it('matches a literal secret even when its text contains the hidden marker',
  masksLiteralValuesContainingHiddenMarker);

function hidesSessionValuesContainingProviderPrefixes() {
  const provider = `sk-proj-${'aB7'.repeat(20)}`;
  const environment = { SESSION_SECRET: `${provider}/private-suffix`, OTHER_TOKEN: 'Bearer' };
  const text = `${environment.SESSION_SECRET}\nBearer dummy-bearer-value\nordinary output\n`;
  expect(maskTerminalOutput(text, environment)).toBe('[hidden]\n[hidden]\nordinary output\n');
}
it('hides complete session values and bearer tokens when their smaller matches overlap',
  hidesSessionValuesContainingProviderPrefixes);

function preservesWindowsLineEndings() {
  const text = 'Bearer dummy-bearer-value\r\nordinary output\r\n';
  expect(maskTerminalOutput(text, emptyEnvironment)).toBe('[hidden]\r\nordinary output\r\n');
}
it('masks secrets in Windows lines while preserving their ordinary line endings',
  preservesWindowsLineEndings);

function keepsColourMarkerAcrossManySmallChunks() {
  const filter = terminalOutputFilter(emptyEnvironment);
  const marker = '-----BEGIN RSA PRIVATE KEY-----';
  let output = '';
  for (const character of marker) {
    const coloured = `${character}\u001b[31m`;
    for (const part of coloured) {
      output += filter.append(part);
    }
  }
  output += filter.append('\nprivate material\n-----END RSA PRIVATE KEY-----\nordinary output\n');
  expect(output).not.toContain('private material');
  expect(output).toContain('ordinary output\n');
}
it('recognises a private-key marker with colour codes split into single-character chunks',
  keepsColourMarkerAcrossManySmallChunks);

function preservesHiddenMarkersOnRepeatedChecks(early: boolean) {
  vi.stubEnv('SESSION_SECRET', 'e');
  const environment = { SESSION_SECRET: 'e' };
  const text = 'Bearer dummy-bearer-value\nordinary output\n';
  const output = maskTerminalOutput(text, environment);
  expect(output).toBe('[hidden]\nordinary output\n');
  const test = fixture();
  const params = { itemId: 'command', output };
  try {
    if (early) {
      test.notify('item/commandExecution/outputSnapshot', params);
    }
    test.command('item/started');
    test.notify('item/commandExecution/outputSnapshot', params);
    test.command('item/completed');
    const expectedOutput = JSON.stringify(output);
    expect(test.frames.at(-1)).toContain(expectedOutput);
  } finally {
    vi.unstubAllEnvs();
  }
}
it.each([true, false])(
  'keeps hidden markers intact through cached and repeated executor checks (early: %s)',
  preservesHiddenMarkersOnRepeatedChecks);

function recognisesPrivateMarkersWithControls(control: string) {
  const filter = terminalOutputFilter(emptyEnvironment);
  const text = `-----BEGIN PRI${control}VATE KEY-----\ndummy-private-body\n`
    + '-----END PRIVATE KEY-----\nordinary\n';
  let output = '';
  for (const character of text) {
    output += filter.append(character);
  }
  output += filter.append('', true);
  expect(output).not.toContain('dummy-private-body');
  expect(output).toContain('ordinary\n');
}
const markerControls = ['\u001b]0;title\u0007', '\u001b]0;title\u001b\\',
  '\u009b31m', '\u0008'];
it.each(markerControls)('recognises a private-key marker split by control text %j',
  recognisesPrivateMarkersWithControls);

function recognisesPgpPrivateKey() {
  const text = '-----BEGIN PGP PRIVATE KEY BLOCK-----\ndummy-private-body\n'
    + '-----END PGP PRIVATE KEY BLOCK-----\nordinary\n';
  expect(maskTerminalOutput(text, emptyEnvironment)).toBe('[hidden]\n[hidden]\n[hidden]\nordinary\n');
}
it('hides PGP private-key blocks through their closing marker', recognisesPgpPrivateKey);
