import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { reportJournal, wireReport } from '../../src/reports/report-journal.ts';
import type { BridgeReport } from '../../src/reports/report-journal.types.ts';
import { itemReport } from '../../src/reports/item-reports.ts';
import { nativeRequests } from '../../src/turns/threads/native-requests.ts';
import { parseTurn } from '../../src/turns/input/turn-frame.ts';
import { turnRunner } from '../../src/turns/turn-runner.ts';
import type { TurnDriver } from '../../src/turns/driver/turn-driver.types.ts';
import type { Turn } from '../../src/turns/input/turn-frame.types.ts';
import { terminalMirror } from '../../src/terminal/output/terminal-mirror.ts';
import type { TerminalSnapshot } from '../../src/terminal/output/history/terminal-snapshot.types.ts';

function terminalFixture() {
  const terminalEvents: unknown[] = [];
  let terminalSnapshot: TerminalSnapshot = { commands: [], idle: true };
  function publishTerminal(snapshot: TerminalSnapshot) {
    terminalSnapshot = structuredClone(snapshot);
  }
  const terminal = terminalMirror(publishTerminal);
  function terminalNotification(input: Turn, event: Record<string, unknown>) {
    const notification = { input, event };
    terminalEvents.push(notification);
    terminal.notification(input, event);
  }
  function terminalEnd(turnId: string) {
    terminal.end(turnId);
  }
  function currentTerminal() {
    return terminalSnapshot;
  }
  return { terminalEvents, terminalNotification, terminalEnd, currentTerminal };
}

function fixtureDriver(journal: string) {
  function rpc(method: string) {
    if (method.startsWith('thread/')) {
      const thread = { id: 'thread', ephemeral: true, path: null };
      const result = { thread };
      return Promise.resolve(result);
    }
    const turn = { id: 'codex-turn' };
    const result = { turn };
    return Promise.resolve(result);
  }
  const transport = vi.fn(rpc);
  function privateSession() {
    function close() {
      // Keep this fixture session open until the test sends its turn result.
    }
    function remainOpen() {
      // Leave the session connected while the test sends native notifications.
    }
    const closed = new Promise<void>(remainOpen);
    const session = { rpc: transport, close, closed };
    return Promise.resolve(session);
  }
  function grant() {
    return Promise.resolve();
  }
  function credential() {
    return { value: 'computer', expiresAt: Date.now() + 60_000 };
  }
  function catalogue() {
    return Promise.resolve();
  }
  function discovered() {
    return Promise.resolve();
  }
  const driver: TurnDriver = { journal, rpc: transport,
    privateSession, grant, credential, catalogue, discovered };
  return { driver, transport };
}

async function fixture(executionMode = 'memory_free', assistantKind?: Turn['assistantKind']) {
  const directory = mkdtempSync(`${tmpdir()}/tool-runner-`);
  const journalOptions = { journal: `${directory}/reports` };
  const journal = reportJournal(journalOptions);
  const reports: BridgeReport[] = [];
  const terminal = terminalFixture();
  const { driver, transport } = fixtureDriver(journalOptions.journal);
  function send(report: BridgeReport) {
    reports.push(wireReport(report));
  }
  function closeSocket() {
    throw new Error('Unexpected socket closure');
  }
  const terminalCallbacks = { terminalNotification: terminal.terminalNotification,
    terminalEnd: terminal.terminalEnd };
  Object.assign(driver, terminalCallbacks);
  const runner = turnRunner(driver, journal, send, closeSocket);
  const frame = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Use a tool', token: 'token', expiresAt: Date.now() + 60_000, executionMode,
    assistantKind,
    tools: [{ key: 'oc_0123456789', serverId: 'fixture', connectionId: 'installed',
      definitions: [], modes: {} }] };
  const input = parseTurn(frame);
  const starting = runner.start(input);
  function hasStarted() {
    expect(reports).toHaveLength(1);
  }
  await vi.waitFor(hasStarted);
  const grantUpdate = { token: 'grant', expiresAt: Date.now() + 60_000 };
  runner.acknowledge(1, grantUpdate);
  await starting;
  function notify(method: string, item: unknown) {
    const params = { threadId: 'thread', item };
    const event = { method, params };
    runner.complete(event);
  }
  function finish() {
    const turn = { status: 'completed' };
    const params = { threadId: 'thread', turn };
    const event = { method: 'turn/completed', params };
    runner.complete(event);
  }
  function reload() {
    const loaded = reportJournal(driver);
    loaded.load();
    return loaded.reports.filter(isToolReport);
  }
  function close() {
    finish();
    const removeOptions = { recursive: true, force: true };
    rmSync(directory, removeOptions);
  }
  function reloadAll() {
    const loaded = reportJournal(driver);
    loaded.load();
    return loaded.reports;
  }
  function journalBytes() {
    return readFileSync(driver.journal, 'utf8');
  }
  return { notify, finish, reload, reloadAll, close, reports, transport, runner,
    journalBytes, terminalEvents: terminal.terminalEvents,
    currentTerminal: terminal.currentTerminal };
}
function isToolReport(report: BridgeReport) {
  return report.type === 'agent.tool_call_started' || report.type === 'agent.tool_call_finished';
}

const previewContexts = [
  { name: 'memory-free', executionMode: 'memory_free', assistantKind: undefined },
  { name: 'personal Memory', executionMode: 'restricted', assistantKind: 'personal' as const },
];

function expectReportedCommand(reports: BridgeReport[]) {
  expect(reports.at(-1)?.type).toBe('agent.command_ran');
}

async function clearsAcknowledgedPreview(context: typeof previewContexts[number]) {
  const setup = await fixture(context.executionMode, context.assistantKind);
  try {
    const secret = 'PRIVATE_COMMAND_ARGUMENT';
    const command = `rg ${secret} /workspace`;
    setup.notify('item/completed', {
      type: 'commandExecution', command, exitCode: 127,
      stdout: secret, environment: { TOKEN: secret },
    });
    const reported = expectReportedCommand.bind(undefined, setup.reports);
    await vi.waitFor(reported);
    const report = setup.reports.at(-1);
    expect(report).toMatchObject({
      type: 'agent.command_ran', activityLabel: 'Searched files', exitCode: 127,
      preview: 'rg ••• •••',
    });
    expect(setup.journalBytes()).not.toContain(secret);
    expect(setup.journalBytes()).not.toContain('rg ••• •••');
    expect(setup.reloadAll().at(-1)).not.toHaveProperty('preview');
    expect(JSON.stringify(setup.reloadAll())).not.toContain(secret);
    setup.runner.acknowledge(report!.sequence);
    expect(setup.reports.at(-1)).not.toHaveProperty('preview');
    expect(setup.journalBytes()).not.toContain(secret);
    expect(setup.journalBytes()).not.toContain('rg ••• •••');
  } finally {
    setup.close();
  }
}
it.each(previewContexts)(
  'sends and clears a masked $name preview without saving it in the journal',
  clearsAcknowledgedPreview);

it('keeps a command report before the turn end while masking runs', async () => {
  const setup = await fixture();
  try {
    setup.notify('item/completed', {
      type: 'commandExecution', command: 'git status --token planted', exitCode: 0,
    });
    setup.finish();
    await vi.waitFor(() => expect(setup.reports.at(-1)?.type).toBe('agent.turn_completed'));
    const types = setup.reports.map(report => report.type);
    expect(types.slice(-2)).toEqual(['agent.command_ran', 'agent.turn_completed']);
    expect(setup.reports.at(-2)?.preview).toBe('git status ••• •••');
  } finally {
    setup.close();
  }
});

async function reportsToolProgress(status: string) {
  const test = await fixture();
  try {
    const item = { type: 'mcpToolCall', id: 'call_1', server: 'oc_0123456789', tool: 'write',
      arguments: { private: 'arguments' }, result: 'private result', error: 'private error',
      status, durationMs: 75 };
    test.notify('item/started', item);
    test.notify('item/completed', item);
    test.notify('item/started', { ...item, server: 'unknown' });
    test.notify('item/completed', { ...item, server: 'unknown' });
    const toolReports = test.reports.filter(isToolReport);
    let expectedStatus = 'failed';
    if (status === 'completed') expectedStatus = 'completed';
    const common = { conversationId: 'chat', assistantId: 'assistant', turnId: 'turn',
      callId: 'call_1', serverId: 'fixture', toolName: 'write' };
    expect(toolReports).toEqual([
      { ...common, type: 'agent.tool_call_started', sequence: 2, previousSequence: 1 },
      { ...common, type: 'agent.tool_call_finished', sequence: 3, previousSequence: 2,
        status: expectedStatus, durationMs: 75 },
    ]);
    expect(test.reload()).toEqual(toolReports);
  } finally { test.close(); }
}
it.each(['completed', 'failed', 'cancelled'])(
  'reports %s tool progress without private data and keeps it after journal reload', reportsToolProgress);

async function refusesPrivateTools() {
  const test = await fixture('restricted');
  try {
    const item = { type: 'mcpToolCall', id: 'call_1', server: 'oc_0123456789', tool: 'write' };
    test.notify('item/started', item);
    test.notify('item/completed', item);
    test.finish();
    expect(test.reports.filter(isToolReport)).toEqual([]);
    expect(test.transport).toHaveBeenCalledWith('turn/interrupt',
      { threadId: 'thread', turnId: 'codex-turn' });
    expect(test.reports.at(-1)).toMatchObject({ type: 'agent.turn_failed',
      reason: 'restricted_tool_refused' });
  } finally { test.close(); }
}
it('still refuses tool calls in private turns', refusesPrivateTools);

async function ignoresInvalidToolReport(fields: Record<string, unknown>) {
  const test = await fixture();
  try {
    const item = { type: 'mcpToolCall', id: 'call_1', server: 'oc_0123456789', tool: 'write',
      ...fields };
    test.notify('item/started', item);
    test.notify('item/completed', item);
    const valid = { ...item, id: 'functions.write:0', tool: 'write', status: 'completed' };
    test.notify('item/started', valid);
    test.notify('item/completed', valid);
    test.finish();
    expect(test.reports).toMatchObject([
      { sequence: 1, type: 'agent.turn_started' },
      { sequence: 2, previousSequence: 1, type: 'agent.tool_call_started',
        callId: 'functions.write:0' },
      { sequence: 3, previousSequence: 2, type: 'agent.tool_call_finished' },
      { sequence: 4, previousSequence: 3, type: 'agent.turn_completed' },
    ]);
    expect(test.reload()).toHaveLength(2);
  } finally {
    test.close();
  }
}
const invalidToolFields = [
  { id: '' }, { id: 'x'.repeat(201) }, { id: 'call\n1' },
  { tool: '' }, { tool: 'x'.repeat(201) }, { tool: 'write\n' },
];
it.each(invalidToolFields)(
  'skips invalid tool fields %j and continues reporting without sequence gaps',
  ignoresInvalidToolReport);

async function ignoresToolNotificationsAfterTurnCompletion() {
  const test = await fixture();
  try {
    test.finish();
    const item = { type: 'mcpToolCall', id: 'late_call', server: 'oc_0123456789', tool: 'write',
      status: 'completed' };
    test.notify('item/started', item);
    test.notify('item/completed', item);
    expect(test.reports).toMatchObject([
      { sequence: 1, type: 'agent.turn_started' },
      { sequence: 2, previousSequence: 1, type: 'agent.turn_completed' },
    ]);
    expect(test.reports.filter(isToolReport)).toEqual([]);
    expect(test.reload()).toEqual([]);
  } finally {
    test.close();
  }
}
it('ignores tool starts and finishes received after the turn completes',
  ignoresToolNotificationsAfterTurnCompletion);

async function reportsUnsupportedConsent() {
  const setup = await fixture();
  try {
    const request = { id: 17, method: 'mcpServer/elicitation/request', params: {
      threadId: 'thread', turnId: 'codex-turn', serverName: 'oc_0123456789',
      mode: 'form', message: 'Private consent text', requestedSchema: { secret: 'private' },
    } };
    const replies: unknown[] = [];
    function send(reply: unknown) { replies.push(reply); }
    const handle = nativeRequests(send, setup.runner.complete.bind(setup.runner));
    handle(request);
    handle(request);
    expect(replies).toEqual([{ id: 17, error: {
      code: -32601, message: 'Native consent is not supported',
    } }]);
    expect(setup.reports).toHaveLength(2);
    expect(setup.reports.at(-1)).toMatchObject({
      type: 'agent.native_consent_refused', nativeRequestId: '17',
      serverName: 'oc_0123456789', serverId: 'fixture', reason: 'unsupported_native_consent',
    });
    expect(JSON.stringify(setup.reports)).not.toContain('Private consent text');
    expect(JSON.stringify(setup.reports)).not.toContain('requestedSchema');
    const saved = setup.reloadAll();
    expect(saved.at(-1)).toEqual(setup.reports.at(-1));
  } finally {
    setup.close();
  }
}
it('reports unsupported native consent without saving its private request', reportsUnsupportedConsent);

async function reportsNativeRefusal(...test: string[]) {
  const [mode, method, requestKind, outcome] = test;

  const setup = await fixture(mode);
  const stdout = vi.spyOn(process.stdout, 'write');
  const stderr = vi.spyOn(process.stderr, 'write');
  try {
    const request = { id: 19, method, params: {
      threadId: 'thread', turnId: 'codex-turn', command: 'PRIVATE_NATIVE_MARKER',
    } };
    setup.runner.complete({ ...request, params: { ...request.params, turnId: 'wrong' } });
    setup.runner.complete({ ...request, params: { threadId: 'thread' } });
    expect(setup.reports).toHaveLength(1);
    const replies: unknown[] = [];
    function send(reply: unknown) { replies.push(reply); }
    const handle = nativeRequests(send, setup.runner.complete.bind(setup.runner));
    handle(request);
    handle(request);
    if (outcome === 'declined') expect(replies).toEqual([{ id: 19, result: { decision: 'decline' } }]);
    else expect(replies).toEqual([{ id: 19, error: {
      code: -32601, message: 'Native request is not supported',
    } }]);
    if (mode === 'memory_free') {
      expect(setup.reports.at(-1)).toMatchObject({ type: 'agent.native_request_refused',
        nativeRequestId: '19', requestKind, outcome });
      expect(setup.reloadAll().at(-1)).toEqual(setup.reports.at(-1));
      expect(JSON.stringify(setup.reloadAll())).not.toContain('PRIVATE_NATIVE_MARKER');
    } else expect(setup.reports).toHaveLength(1);
    expect(JSON.stringify(stdout.mock.calls)).not.toContain('PRIVATE_NATIVE_MARKER');
    expect(JSON.stringify(stderr.mock.calls)).not.toContain('PRIVATE_NATIVE_MARKER');
    setup.finish();
    const count = setup.reports.length;
    setup.runner.complete(request);
    expect(setup.reports).toHaveLength(count);
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
    setup.close();
  }
}
const nativeCases = [
  ['memory_free', 'item/commandExecution/requestApproval', 'shell', 'declined'],
  ['memory_free', 'item/fileChange/requestApproval', 'file_change', 'declined'],
  ['memory_free', 'item/permissions/requestApproval', 'permissions', 'unsupported'],
  ['memory_free', 'item/tool/requestUserInput', 'user_input', 'unsupported'],
  ['memory_free', 'future/request', 'other', 'unsupported'],
  ['restricted', 'item/commandExecution/requestApproval', 'shell', 'declined'],
];
it.each(nativeCases)('records only matching running memory-free native requests: %s %s',
  reportsNativeRefusal);

function refusesUnboundNativeTurn() {
  const turn = parseTurn({ id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Hello', token: 'token', expiresAt: Date.now() + 60_000, executionMode: 'memory_free' });
  const params = { threadId: 'thread' };
  expect(itemReport(turn, params, 'item/commandExecution/requestApproval', 19)).toBeUndefined();
}
it('records no native request without a bound Codex turn id', refusesUnboundNativeTurn);

function refusesInvalidNativeId(requestId: number) {
  const turn = parseTurn({ id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Hello', token: 'token', expiresAt: Date.now() + 60_000, executionMode: 'memory_free' });
  const params = { threadId: 'thread', turnId: 'codex-turn' };
  expect(itemReport(turn, params, 'item/commandExecution/requestApproval',
    requestId, 'codex-turn')).toBeUndefined();
}
it.each([1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity])(
  'records no native request with invalid numeric id %s', refusesInvalidNativeId);

function refusesInvalidJournalNativeField(field: string, value: string, message: string) {
  const directory = mkdtempSync(`${tmpdir()}/invalid-native-report-`);
  try {
    const path = `${directory}/reports`;
    const report = { sequence: 1, conversationId: 'chat', turnId: 'turn', assistantId: 'assistant',
      type: 'agent.native_request_refused', nativeRequestId: '19',
      requestKind: 'shell', outcome: 'declined', [field]: value };
    writeFileSync(path, JSON.stringify(report) + '\n');
    const journal = reportJournal({ journal: path });
    expect(journal.load).toThrow(message);
    expect(journal.reports).toHaveLength(0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it.each([
  ['requestKind', 'bad-kind', 'Invalid request kind'],
  ['outcome', 'accepted', 'Invalid request outcome'],
])('refuses a saved native report with invalid %s', refusesInvalidJournalNativeField);

async function mirrorsRunningCommands(executionMode: string) {
  const setup = await fixture(executionMode);
  const snapshotParams = { threadId: 'thread', itemId: 'command', output: 'Early output\n' };
  const snapshot = { method: 'item/commandExecution/outputSnapshot', params: snapshotParams };
  try {
    setup.runner.complete(snapshot);
    const command = { type: 'commandExecution', id: 'command', command: 'git status --short' };
    setup.notify('item/started', command);
    const deltaParams = { threadId: 'thread', itemId: 'command', delta: 'Live output\n' };
    const delta = { method: 'item/commandExecution/outputDelta', params: deltaParams };
    setup.runner.complete(delta);
    setup.finish();
    const runningEvents = setup.terminalEvents.length;
    setup.runner.complete(snapshot);
    const lateCommand = { type: 'commandExecution', id: 'late-command', command: 'git status' };
    setup.notify('item/started', lateCommand);
    expect(setup.terminalEvents).toHaveLength(runningEvents);
    if (executionMode === 'memory_free') {
      expect(setup.terminalEvents).toMatchObject([
        { event: { method: 'item/commandExecution/outputSnapshot' } },
        { input: { id: 'turn' }, event: { method: 'item/started' } },
        { event: { method: 'item/commandExecution/outputDelta',
          params: { delta: 'Live output\n' } } },
        { event: { method: 'turn/completed' } },
      ]);
    } else {
      expect(setup.terminalEvents).toEqual([]);
    }
    expect(setup.journalBytes()).not.toContain('Live output');
    expect(setup.journalBytes()).not.toContain('Early output');
  } finally {
    setup.close();
  }
}
it.each(['memory_free', 'restricted'])(
  'mirrors only active commands allowed in %s turns, without saving output', mirrorsRunningCommands);

async function showsDurationWhenTurnFails() {
  const setup = await fixture();
  const clock = vi.spyOn(performance, 'now');
  try {
    clock.mockReturnValue(1000);
    const item = { type: 'commandExecution', id: 'unfinished', command: 'git status' };
    setup.notify('item/started', item);
    clock.mockReturnValue(2234);
    const turn = { status: 'failed' };
    const params = { threadId: 'thread', turn };
    const failed = { method: 'turn/completed', params };
    setup.runner.complete(failed);
    expect(setup.reports.at(-1)?.type).toBe('agent.turn_failed');
    expect(setup.currentTerminal()).toMatchObject({
      idle: true, commands: [{ result: 'Interrupted · 1234 ms' }],
    });
  } finally {
    clock.mockRestore();
    setup.close();
  }
}
it('shows elapsed duration when a turn fails before its command completes',
  showsDurationWhenTurnFails);

async function savesPersonalMemoryCommand() {
  const setup = await fixture('restricted', 'personal');
  try {
    const item = { type: 'commandExecution', command: 'python3 -c "print(17 * 23)"',
      exitCode: 0, stdout: '391', environment: { TOKEN: 'PRIVATE_COMMAND_ARGUMENT' } };
    setup.notify('item/completed', item);
    setup.finish();
    function hasCompleted() {
      expect(setup.reports.at(-1)?.type).toBe('agent.turn_completed');
    }
    await vi.waitFor(hasCompleted);
    const types = setup.reports.map(reportType);
    expect(types).toEqual(['agent.turn_started', 'agent.command_ran', 'agent.turn_completed']);
    const saved = setup.reloadAll();
    expect(saved[1]).toMatchObject({ type: 'agent.command_ran', exitCode: 0,
      sequence: 2, previousSequence: 1 });
    expect(saved[1]?.commandDigest).toMatch(/^[a-f0-9]{64}$/u);
    expect(setup.journalBytes()).not.toContain(item.command);
    expect(setup.journalBytes()).not.toContain('PRIVATE_COMMAND_ARGUMENT');
  } finally {
    setup.close();
  }
}
function reportType(report: BridgeReport) {
  return report.type;
}
it('saves a personal Memory command before completion and keeps it after journal reload',
  savesPersonalMemoryCommand);

const privateCommandContexts = [
  { name: 'team', assistantKind: 'team' },
  { name: 'shared', assistantKind: 'personal', sharingClass: 'shared_only' },
  { name: 'routine', assistantKind: 'personal', senderAttemptId: 'attempt',
    rootId: 'root', messageId: 'message', threadId: 'thread' },
  { name: 'legacy private' },
];
function keepsPrivateCommandsUnreported(context: typeof privateCommandContexts[number]) {
  const frame = { ...context, id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Use a tool', token: 'fixture', expiresAt: Date.now() + 60_000,
    executionMode: 'restricted' };
  const turn = parseTurn(frame);
  const item = { type: 'commandExecution', command: 'python3', exitCode: 0 };
  const params = { threadId: 'thread', item };
  expect(itemReport(turn, params, 'item/completed')).toBeUndefined();
}
it.each(privateCommandContexts)('keeps $name commands out of reports',
  keepsPrivateCommandsUnreported);
