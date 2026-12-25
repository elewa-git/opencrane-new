import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import type { ToolCatalogue } from '../../src/turns/threads/thread-loads.types.ts';
import type { JsonObject, JsonValue } from '../../src/json/message.types.ts';
import { reportJournal } from '../../src/reports/report-journal.ts';
import type { BridgeReport } from '../../src/reports/report-journal.types.ts';
import { parseTurn, requiredString } from '../../src/turns/input/turn-frame.ts';
import { turnRunner } from '../../src/turns/turn-runner.ts';
import type { TurnDriver } from '../../src/turns/driver/turn-driver.types.ts';
import type { ToolServer } from '../../src/turns/input/turn-frame.types.ts';
import { jsonObject } from '../../src/json/message.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { restrictedExecution } from '../support/bridge-examples.ts';
import { threadLoads } from '../../src/turns/threads/thread-loads.ts';

const firstChat = 'chat-A';
const otherChat = 'chat-B';
const personalAssistant = 'personal';
const catalogueRegistration = 'catalogue';
const noThread = 'notLoaded';
const reloadFailure = 'The tools for this conversation could not be reloaded. Send your message again.';

interface Operation
{
  method: string;
  params: Record<string, JsonValue | ToolServer[] | undefined>;
}

const tools: ToolServer[] = [{ key: 'oc_0123456789', serverId: 'server', connectionId: 'installed',
  modes: { read: 'allow' as const },
  definitions: ['{"name":"read","inputSchema":{"type":"object"}}'] }];

function fixture()
{
  const directory = mkdtempSync(`${tmpdir()}/thread-loads-`);
  const reports: BridgeReport[] = [];
  const operations: Operation[] = [];
  let staysLoaded = false;
  let refuseBinding = false;
  let missingDiscovery = false;
  function rpc(method: string, params: JsonObject): Promise<JsonValue>
  {
    operations.push({ method, params });
    if (method === SessionExample.LoadedThreads) {
      return Promise.resolve({ data: staysLoaded ? ['thread-chat-A', 'thread-chat-B'] : ['thread-chat-B'] });
    }
    if (method === SessionExample.ReleaseThread)
      return Promise.resolve({ status: SessionExample.Unsubscribed });
    if (method === SessionExample.StartThread) {
      let threadId = 'thread-chat-A';
      if (operations.some(isThreadBLoad))
        threadId = 'thread-chat-B';
      return Promise.resolve({ thread: { id: threadId } });
    }
    if (method === SessionExample.ResumeThread) {
      const id = requiredString(params, 'threadId');
      return Promise.resolve({ thread: { id } });
    }
    return Promise.resolve({ turn: { id: 'codex-turn' } });
  }
  function isThreadBLoad(operation: typeof operations[number])
  {
    return operation.method === catalogueRegistration && operation.params['conversation'] === otherChat;
  }
  function grant()
  {
    return Promise.resolve();
  }
  function credential()
  {
    return { value: 'computer', expiresAt: Date.now() + 60_000 };
  }
  function catalogue(input: ToolCatalogue)
  {
    const { loadKey, conversation, tools: list, thread } = input;
    operations.push({ method: catalogueRegistration, params: { loadKey, conversation, tools: list, thread } });
    const previous = operations.at(-2);
    if (refuseBinding && thread && previous?.method === SessionExample.ResumeThread) {
      refuseBinding = false;
      return Promise.reject(new Error('Binding reply lost'));
    }
    return Promise.resolve();
  }
  function dropCatalogue(loadKey: string)
  {
    operations.push({ method: 'dropCatalogue', params: { loadKey } });
    return Promise.resolve();
  }
  function discovered(loadKey: string)
  {
    if (missingDiscovery)
      return Promise.reject(new Error('No discovery'));
    operations.push({ method: 'discovered', params: { loadKey } });
    return Promise.resolve();
  }
  const driver = { journal: `${directory}/reports`, rpc, grant, credential,
    catalogue, dropCatalogue, discovered } satisfies TurnDriver;
  const journal = reportJournal(driver);
  function send(report: BridgeReport)
  {
    reports.push(report);
  }
  function closeSocket()
  {
    throw new Error('Unexpected socket closure');
  }
  let runner = turnRunner(driver, journal, send, closeSocket);
  async function start(id: string, list = tools, conversation = firstChat, personalMemory = false)
  {
    const settings = personalMemory
      ? { assistantKind: personalAssistant, executionMode: restrictedExecution } : {};
    const frame = { id, conversationId: conversation, assistantId: 'assistant',
      requesterId: 'alice', text: 'Local turn', token: 'frame', expiresAt: Date.now() + 60_000,
      tools: list, ...settings };
    const input = parseTurn(frame);
    const started = runner.start(input);
    function awaitingGrant()
    {
      const waitingCount = expect(runner.waiting.size);
      waitingCount.toBe(1);
    }
    await vi.waitFor(awaitingGrant);
    const sequence = [...runner.waiting.keys()][0]!;
    runner.acknowledge(sequence, { token: 'grant', expiresAt: Date.now() + 60_000 });
    await started;
  }
  function finish(conversation = firstChat)
  {
    runner.complete({ method: SessionExample.FinishTurn, params: { threadId: `thread-${conversation}`,
      turn: { status: SessionExample.Completed } } });
  }
  function stuck()
  {
    staysLoaded = true;
  }
  function unstuck()
  {
    staysLoaded = false;
  }
  function refuseNextBinding()
  {
    refuseBinding = true;
  }
  function refuseDiscovery()
  {
    missingDiscovery = true;
  }
  function restart()
  {
    runner = turnRunner(driver, journal, send, closeSocket);
  }
  function restartFromDisk()
  {
    const restored = reportJournal(driver);
    restored.load();
    runner = turnRunner(driver, restored, send, closeSocket);
  }
  function close()
  {
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  }
  return { start, finish, stuck, unstuck, refuseNextBinding, refuseDiscovery, restart, close, operations, reports,
    restartFromDisk, get runner()
    {
      return runner;
    } };
}

async function reusesPersonalMemoryThread(restarted: boolean)
{
  const test = fixture();
  try {
    await test.start('first', [], firstChat, true);
    test.finish();
    if (restarted) {
      test.restartFromDisk();
    }
    const previousCount = test.operations.length;
    await test.start('second', [], firstChat, true);
    const later = test.operations.slice(previousCount);
    const resumes = later.filter(isThreadResume);
    const starts = later.filter(isThreadStart);
    const requests = expect(resumes);
    requests.toHaveLength(1);
    const resumedThread = expect(resumes[0]?.params['threadId']);
    resumedThread.toBe('thread-chat-A');
    const freshThreads = expect(starts);
    freshThreads.toHaveLength(0);
  } finally {
    test.close();
  }
}
it.each([false, true])('resumes personal Memory after completion (restart: %s)',
  reusesPersonalMemoryThread);

async function startsAndReloadsAfterCompletion()
{
  const test = fixture();
  try {
    await test.start('first');
    const catalogue = expect(test.operations[0]);
    catalogue.toMatchObject({ method: catalogueRegistration,
      params: { conversation: firstChat, tools } });
    const loadKey = requiredString(test.operations[0]!.params, 'loadKey');
    const registeredKey = expect(loadKey);
    registeredKey.toMatch(/^[a-f0-9]{32}$/u);
    const start = test.operations.find(isThreadStart)!;
    const configuration = expect(start.params);
    configuration.toMatchObject({ config: { mcp_servers: {
      oc_0123456789: { url: `http://127.0.0.1:8080/mcp/${loadKey}/oc_0123456789`,
        bearer_token_env_var: 'PROXY_CALLER_TOKEN' },
    } } });
    test.finish();
    const previousCount = test.operations.length;
    await test.start('same');
    const expectedTurn = { threadId: 'thread-chat-A' };
    const methods: string[] = [];
    for (const operation of test.operations.slice(previousCount)) methods.push(operation.method);
    const renewedMethods = expect(methods);
    renewedMethods.toEqual([SessionExample.ReleaseThread, SessionExample.LoadedThreads, catalogueRegistration,
      SessionExample.ResumeThread, catalogueRegistration, 'discovered', SessionExample.StartTurn]);
    const resumedTurn = expect(test.operations.at(-1)?.params);
    resumedTurn.toMatchObject(expectedTurn);
  } finally { test.close(); }
}
function isThreadStart(operation: Operation)
{
  return operation.method === SessionExample.StartThread;
}
it('registers before loading and releases the list when the turn finishes', startsAndReloadsAfterCompletion);

async function reloadsChangedList(empty: boolean)
{
  const test = fixture();
  try {
    await test.start('first');
    test.finish();
    await test.start('busy', tools, otherChat);
    const previousCount = test.operations.length;
    let changed = [{ ...tools[0]!, definitions: ['{"name":"after"}'], modes: { after: 'allow' as const } }];
    if (empty)
      changed = [];
    await test.start('changed', changed);
    const operations = test.operations.slice(previousCount);
    const methods: string[] = [];
    for (const operation of operations) methods.push(operation.method);
    const expectedMethods = [SessionExample.ReleaseThread, SessionExample.LoadedThreads,
      catalogueRegistration, SessionExample.ResumeThread, catalogueRegistration];
    if (!empty)
      expectedMethods.push('discovered');
    expectedMethods.push(SessionExample.StartTurn);
    const selectedMethods = expect(methods);
    selectedMethods.toEqual(expectedMethods);
    const releasedThread = expect(operations[0]!.params);
    releasedThread.toEqual({ threadId: 'thread-chat-A' });
    const resumeConfig = operations[3]!.params['config'];
    const activeThread = expect(operations[3]!.params['threadId']);
    activeThread.toBe('thread-chat-A');
    if (empty) {
      const clearedServers = expect(jsonObject(resumeConfig)['mcp_servers']);
      clearedServers.toEqual({});
    }
    else {
      const config = jsonObject(resumeConfig);
      const servers = jsonObject(config['mcp_servers']);
      const registeredServer = expect(servers['oc_0123456789']);
      registeredServer.toBeDefined();
    }
    for (const operation of operations) {
      const otherThread = expect(operation.params['threadId']);
      otherThread.not.toBe('thread-chat-B');
    }
  } finally { test.close(); }
}
it.each([false, true])('reloads only A when its list changes (empty: %s) while B runs', reloadsChangedList);

async function failsUnconfirmedReload()
{
  const test = fixture();
  try {
    await test.start('first');
    test.finish();
    test.stuck();
    const previousCount = test.operations.length;
    const changed = parseTurn({ id: 'changed', conversationId: firstChat, assistantId: 'assistant',
      requesterId: 'alice', text: 'No tool', token: 'frame', expiresAt: Date.now() + 60_000 });
    await test.runner.start(changed);
    const operations = test.operations.slice(previousCount);
    const startedTurn = expect(operations.some(isTurnStart));
    startedTurn.toBe(false);
    const turnFailure = expect(test.reports.at(-1));
    turnFailure.toMatchObject({ type: BridgeExample.Failed });
    const message = test.reports.find(isReloadMessage);
    const reloadMessage = expect(message?.text);
    reloadMessage.toBe(reloadFailure);
    test.unstuck();
    const retryStart = test.operations.length;
    await test.start('next-after-stuck');
    const nextOperations = test.operations.slice(retryStart);
    const initialMethod = expect(nextOperations[0]?.method);
    initialMethod.toBe(SessionExample.ReleaseThread);
    const retryConfiguration = expect(nextOperations.find(isThreadResume)?.params['config']);
    retryConfiguration.toBeDefined();
  } finally { test.close(); }
}
function isTurnStart(operation: Operation)
{
  return operation.method === SessionExample.StartTurn;
}
function isReloadMessage(report: BridgeReport)
{
  return report.type === BridgeExample.Message && report.text?.includes('could not be reloaded');
}
it('fails with plain text and never starts a turn when unload is not confirmed',
  failsUnconfirmedReload, 15_000);

async function resumesAfterRestart()
{
  const test = fixture();
  try {
    await test.start('first');
    test.finish();
    test.restart();
    const previousCount = test.operations.length;
    await test.start('next');
    const operations = test.operations.slice(previousCount);
    const registration = expect(operations[2]!.method);
    registration.toBe(catalogueRegistration);
    const resumedWork = expect(operations[3]);
    resumedWork.toMatchObject({ method: SessionExample.ResumeThread, params: {
      threadId: 'thread-chat-A',
    } });
    const restoredConfiguration = expect(operations[3]!.params['config']);
    restoredConfiguration.toBeDefined();
  } finally { test.close(); }
}
it('resumes with a fresh list and URL when the bridge has no remembered loads', resumesAfterRestart);

async function unloadsAfterIncompleteReload()
{
  const test = fixture();
  try {
    await test.start('first');
    test.finish();
    test.refuseNextBinding();
    const otherTools = [{ ...tools[0]!, definitions: ['{"name":"other"}'], modes: { other: 'allow' as const } }];
    const failed = parseTurn({ id: SessionExample.Failed, conversationId: firstChat, assistantId: 'assistant',
      requesterId: 'alice', text: 'Changed tools', token: 'frame',
      expiresAt: Date.now() + 60_000, tools: otherTools });
    await test.runner.start(failed);
    const failedTurn = expect(test.reports.at(-1));
    failedTurn.toMatchObject({ type: BridgeExample.Failed });
    const previousCount = test.operations.length;
    await test.start('retry', []);
    const operations = test.operations.slice(previousCount);
    const previousThread = expect(operations[0]);
    previousThread.toEqual({ method: SessionExample.ReleaseThread,
      params: { threadId: 'thread-chat-A' } });
    const currentThreads = expect(operations[1]!.method);
    currentThreads.toBe(SessionExample.LoadedThreads);
    const resume = operations.find(isThreadResume)!;
    const updatedTools = expect(resume.params);
    updatedTools.toMatchObject({ config: { mcp_servers: {} } });
  } finally { test.close(); }
}
function isThreadResume(operation: Operation)
{
  return operation.method === SessionExample.ResumeThread;
}
it('unloads a partly loaded thread before retrying with another list', unloadsAfterIncompleteReload);

async function refusesLateResume()
{
  const operations: string[] = [];
  const discoveredKeys = new Set<string>();
  let activeKey = '';
  let lateKey = '';
  let resumeCount = 0;
  function catalogue(input: ToolCatalogue)
  {
    activeKey = input.loadKey;
    return Promise.resolve();
  }
  function dropCatalogue(loadKey: string)
  {
    discoveredKeys.delete(loadKey);
    return Promise.resolve();
  }
  function discovered(loadKey: string)
  {
    if (!discoveredKeys.has(loadKey))
      return Promise.reject(new Error('No discovery'));
    return Promise.resolve();
  }
  function rpc(method: string)
  {
    operations.push(method);
    if (method === SessionExample.LoadedThreads)
      return Promise.resolve({ data: [] });
    if (method === SessionExample.ReleaseThread)
      return Promise.resolve({ status: noThread });
    if (method === SessionExample.ResumeThread) {
      resumeCount += 1;
      if (resumeCount === 1) {
        lateKey = activeKey;
        return Promise.reject(new Error('Thread resume timed out after 30 seconds'));
      }
      if (resumeCount === 2) {
        // Finish the old resume first. Codex then rejoins it and ignores the new config.
        discoveredKeys.add(lateKey);
      } else
        discoveredKeys.add(activeKey);
      return Promise.resolve({ thread: { id: 'thread-chat-A' } });
    }
    return Promise.resolve({});
  }
  const driver = { rpc, catalogue, dropCatalogue, discovered };
  const loads = threadLoads(driver);
  const input = parseTurn({ id: SessionExample.Failed, conversationId: firstChat, assistantId: 'assistant',
    text: 'Local turn', token: 'frame', expiresAt: Date.now() + 60_000, tools });
  const firstFailure = expect(loads.load(input, 'thread-chat-A', {}));
  await firstFailure.rejects.toThrow();
  const lateFailure = expect(loads.load(input, 'thread-chat-A', {}));
  await lateFailure.rejects.toThrow();
  const retryStart = operations.length;
  await loads.load(input, 'thread-chat-A', {});
  const releasedAfterRetry = expect(operations.slice(retryStart));
  releasedAfterRetry.toContain(SessionExample.ReleaseThread);
  const attempts = expect(resumeCount);
  attempts.toBe(3);
}
it('refuses a new load ignored after a timed-out resume finishes late', refusesLateResume);

async function reportsMissingDiscovery()
{
  const test = fixture();
  try {
    test.refuseDiscovery();
    const input = parseTurn({ id: 'missing', conversationId: firstChat, assistantId: 'assistant',
      text: 'Local turn', token: 'frame', expiresAt: Date.now() + 60_000, tools });
    await test.runner.start(input);
    const turnStarts = expect(test.operations.some(isTurnStart));
    turnStarts.toBe(false);
    const terminalReport = expect(test.reports.at(-1)?.type);
    terminalReport.toBe(BridgeExample.Failed);
    const feedback = expect(test.reports.find(isReloadMessage)?.text);
    feedback.toBe(
      reloadFailure);
  } finally { test.close(); }
}
it('fails with the existing plain message before a turn whose list was not discovered',
  reportsMissingDiscovery);
