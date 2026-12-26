/** @file Exercise Computer model selection at initial admission, renewal and recovery. */
import { deepStrictEqual, ok, rejects, strictEqual, throws } from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { memoryFreeExecution, restrictedExecution } from '../support/bridge-examples.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import { reportJournal, wireReport } from '../../src/reports/report-journal.ts';
import type { BridgeReport } from '../../src/reports/report-journal.types.ts';
import { turnRunner } from '../../src/turns/turn-runner.ts';
import { nativeTurnTermination } from '../../src/turns/turn-outcome.ts';
import type { Turn } from '../../src/turns/input/turn-frame.types.ts';
import type { TurnDriver } from '../../src/turns/driver/turn-driver.types.ts';
import { readAcknowledgedGrant } from '../../src/turns/active/grant.ts';
import { GrantRequests } from '../../src/turns/active/grant-requests.ts';
import type { SettleGrant, TurnRunnerState } from '../../src/turns/active/runner.types.ts';

// Pin the wire examples independently of the production request and report types.
const OutcomeExample = {
  Completed: 'completed',
  Failed: 'failed',
  Interrupted: 'interrupted',
  OutputLost: 'agent.output_lost',
} as const;

const startTurn = 'turn/start';
const interruptTurn = 'turn/interrupt';
const chatTask = 'chat_turn';
const commandItem = 'commandExecution';
const nativeId = 'codex-turn';
const outputLimit = 'model_output_limit';
const stopped = 'stop_interrupted';
const modelError = 'model_error';
const refusedTool = 'restricted_tool_refused';
const accessRefused = 'model_access_refused';
const completionMethod = 'turn/completed';
const itemStartedMethod = 'item/started';
const terminationProof = 'turn_completed';

function pendingGrant()
{
  const directory = mkdtempSync(`${tmpdir()}/pending-grant-`);
  const driver = { journal: `${directory}/reports` };
  const journal = reportJournal(driver);
  const turn = { id: 'turn', assistantId: 'assistant', conversationId: 'chat' };
  const first = journal.append(turn, 'turn_started');
  const second = journal.append(turn, 'turn_started');
  const state: Pick<TurnRunnerState, 'waiting'> = { waiting: new Map<number, SettleGrant>() };
  const sent: BridgeReport[] = [];
  const send = sent.push.bind(sent);
  const requests = new GrantRequests(journal, send, state);

  function dispose()
  {
    rmSync(directory, { recursive: true, force: true });
  }

  return { first, second, requests, state, sent, dispose };
}

async function waitsForMatchingGrant()
{
  const { first, second, requests, state, sent, dispose } = pendingGrant();
  try
  {
    const grant = requests.waitForGrant(second.sequence, second);
    deepStrictEqual(sent, [second]);
    const token = 'grant';
    const expiresAt = Date.now() + 30_000;
    const valid = { token, expiresAt };
    const retry = { ...valid, retryable: true };
    requests.acknowledge(first.sequence, valid);
    requests.acknowledge(second.sequence, retry);
    requests.acknowledge(second.sequence, { token, expiresAt: Number.NaN });
    requests.acknowledge(second.sequence, { token, expiresAt: 0 });
    ok(state.waiting.has(second.sequence));
    requests.acknowledge(second.sequence, valid);
    const approved = await grant;
    strictEqual(approved.token, token);
    strictEqual(state.waiting.size, 0);
  }
  finally
  {
    dispose();
  }
}

async function refusesOrExpiresGrant()
{
  const { first, second, requests, state, dispose } = pendingGrant();
  try
  {
    const grant = requests.waitForGrant(first.sequence);
    const renewal = requests.waitForGrant(second.sequence);
    const refusal = { refused: 'blocked', token: 'ignored', expiresAt: Date.now() + 30_000 };
    requests.acknowledge(first.sequence, refusal);
    await rejects(grant, /blocked/);
    requests.expireRenewal(second.sequence);
    await rejects(renewal, /No new turn pass/);
    strictEqual(state.waiting.size, 0);
  }
  finally
  {
    dispose();
  }
}

function rejectsInvalidSequences()
{
  const { requests, dispose } = pendingGrant();
  try
  {
    for (const sequence of [0, 3, '1', Number.NaN, 1.5])
    {
      const acknowledge = requests.acknowledge.bind(requests, sequence);
      throws(acknowledge, /Invalid ack/);
    }
  }
  finally
  {
    dispose();
  }
}

it('keeps a pending grant until the matching valid reply arrives', waitsForMatchingGrant);
it('handles an explicit refusal and an expired renewal separately', refusesOrExpiresGrant);
it('rejects acknowledgements outside the report sequence', rejectsInvalidSequences);

function readsOnlyGrantedFields()
{
  const context = { omittedExchanges: 1, exchanges: [] };
  const token = 'test-token';
  const expiresAt = 30_000;
  const model = 'test-model.1';
  const input = { context, token: 'ignored', expiresAt: 0, model, extra: 'ignored' };
  const grant = readAcknowledgedGrant(input, token, expiresAt);
  deepStrictEqual(grant, { token, expiresAt, context, model, initialInput: undefined });
}

function refusesInvalidGrantFields()
{
  const token = 'test-token';
  const expiresAt = 30_000;
  const invalidModel = readAcknowledgedGrant({ model: 'bad name' }, token, expiresAt);
  ok(invalidModel instanceof Error);
  const invalidContext = readAcknowledgedGrant({ context: new Date() }, token, expiresAt);
  ok(invalidContext instanceof Error);
  const invalidInput = readAcknowledgedGrant({ initialInput: false }, token, expiresAt);
  ok(invalidInput instanceof Error);
}

it('keeps only the approved fields from an acknowledgement', readsOnlyGrantedFields);
it('rejects an invalid model, context or initial input in a grant', refusesInvalidGrantFields);

/** Invalid wire values exercise rejection before the Computer can grant access. */
type ModelExample = string | number | null | Record<string, never> | undefined;

type ExampleMode = typeof restrictedExecution | typeof memoryFreeExecution;

function modelFixture(initialModel: ModelExample, executionMode: ExampleMode = memoryFreeExecution)
{
  const directory = mkdtempSync(`${tmpdir()}/turn-model-`);
  const calls: JsonObject[] = [];
  const grants: string[] = [];
  const reports: BridgeReport[] = [];
  let model = initialModel;
  function rpc(method: string, params: JsonObject)
  {
    if (method === startTurn) {
      calls.push(params);
    }
    return Promise.resolve({ thread: { id: 'thread', ephemeral: true, path: null },
      turn: { id: nativeId } });
  }
  function grant(_thread: string, _conversation: string, token: string)
  {
    if (token) {
      grants.push(token);
    }
    return Promise.resolve();
  }
  function credential()
  {
    return { value: 'computer', expiresAt: Date.now() + 60_000 };
  }
  function close()
  {}
  function send(report: BridgeReport)
  {
    reports.push(report);
    function acknowledge()
    {
      const reply = { token: 'fresh', expiresAt: Date.now() + 60_000, model };
      runner.acknowledge(report.sequence, reply);
    }
    if (report.type === BridgeExample.Started) {
      queueMicrotask(acknowledge);
    }
  }
  function keepSessionOpen()
  {}
  const closed = new Promise<void>(keepSessionOpen);
  function privateSession()
  {
    return Promise.resolve({ rpc, close, closed });
  }
  const driver: TurnDriver = { rpc, grant, credential, privateSession,
    journal: `${directory}/reports` };
  const journal = reportJournal(driver);
  const runner = turnRunner(driver, journal, send, close);
  const input = {
    id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    executionMode, text: 'Hello', token: 'initial',
    expiresAt: Date.now() + 60_000, taskKind: chatTask, omittedAttachments: 0,
  };
  function setModel(next: string | undefined)
  {
    model = next;
  }
  function finish()
  {
    runner.complete({ method: completionMethod, params: {
      threadId: 'thread', turn: { status: OutcomeExample.Completed },
    } });
    rmSync(directory, { recursive: true, force: true });
  }
  return { runner, input, calls, grants, reports, setModel, finish, driver, rpc };
}

async function refusesInvalidModel(model: ModelExample)
{
  const test = modelFixture(model);
  try {
    await test.runner.start(test.input);
    strictEqual(test.calls.length, 0);
    strictEqual(test.grants.length, 0);
    strictEqual(test.reports.at(-1)?.type, BridgeExample.Failed);
  } finally {
    test.finish();
  }
}
it.each(['', null, 42, {}, 'x'.repeat(201), 'model\nother'])(
  'refuses an invalid acknowledged model %j before granting or executing', refusesInvalidModel);

async function refusesChangedRenewal(model: string | undefined)
{
  const test = modelFixture('gpt-6-luna');
  try {
    await test.runner.start(test.input);
    const firstCall = expect(test.calls[0]);
    firstCall.toMatchObject({ model: 'gpt-6-luna' });
    test.setModel(model);
    await rejects(test.runner.renew('thread'), /Turn model changed/);
    strictEqual(test.grants.length, 1);
    strictEqual(test.calls.length, 1);
    test.setModel('gpt-6-luna');
    await test.runner.renew('thread');
    strictEqual(test.grants.length, 2);
    strictEqual(test.calls.length, 1);
  } finally {
    test.finish();
  }
}
it.each(['gpt-6.1-sol', undefined])(
  'refuses a renewed model %j that differs from the running turn', refusesChangedRenewal);

async function keepsLegacyTaskModel()
{
  const test = modelFixture(undefined);
  try {
    await test.runner.start(test.input);
    const firstCall = expect(test.calls[0]);
    firstCall.toMatchObject({ model: 'gpt-6.1-sol' });
    await test.runner.renew('thread');
    strictEqual(test.grants.length, 2);
    strictEqual(test.calls.length, 1);
  } finally {
    test.finish();
  }
}
it('keeps task-table selection and renewal when an older server omits the model',
  keepsLegacyTaskModel);

async function doesNotRepeatAnAdmittedSharedTurnAfterRestart()
{
  const directory = mkdtempSync(`${tmpdir()}/shared-turn-restart-`);
  const journalPath = `${directory}/reports`;
  const firstJournal = reportJournal({ journal: journalPath });
  firstJournal.append({ id: 'turn', conversationId: 'child', assistantId: 'assistant',
    executionMode: restrictedExecution, sharingClass: 'shared_only' }, BridgeExample.Started, {
    threadId: 'thread',
  });
  const reopenedJournal = reportJournal({ journal: journalPath });
  reopenedJournal.load();
  const calls: string[] = [];
  const reports: BridgeReport[] = [];
  function rpc(method: string)
  {
    calls.push(method);
    return Promise.resolve({});
  }
  function grant()
  {
    return Promise.resolve();
  }
  function credential()
  {
    return { value: 'computer', expiresAt: Date.now() + 60_000 };
  }
  function closeSocket()
  {}
  const driver: TurnDriver = {
    rpc,
    grant,
    credential,
    journal: journalPath,
  };
  function send(report: BridgeReport)
  {
    reports.push(report);
  }
  const runner = turnRunner(driver, reopenedJournal, send, closeSocket);
  const input: Turn = {
    id: 'turn', conversationId: 'child', assistantId: 'assistant', requesterId: 'bob',
    executionMode: restrictedExecution, sharingClass: 'shared_only',
    text: 'new child turn', token: 'token', expiresAt: Date.now() + 60_000,
    taskKind: chatTask, omittedAttachments: 0,
  };

  try {
    strictEqual(reopenedJournal.reports[0]?.sharingClass, 'shared_only');
    const savedReports = expect(reopenedJournal.reports);
    savedReports.toMatchObject([
      { type: BridgeExample.Started, turnId: 'turn' },
      { type: BridgeExample.Failed, turnId: 'turn' },
    ]);
    reopenedJournal.replay(0, new Map<number, SettleGrant>(), send);
    const replayedReports = expect(reports);
    replayedReports.toMatchObject([
      { type: BridgeExample.Started, sharingClass: 'shared_only' },
      { type: BridgeExample.Failed },
    ]);
    await runner.start(input);
    deepStrictEqual(calls, []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it('fails an admitted shared turn on restart without dispatching it again',
  doesNotRepeatAnAdmittedSharedTurnAfterRestart);

function keepsSharedOutputThread()
{
  const directory = mkdtempSync(`${tmpdir()}/shared-output-thread-`);
  try {
    const journal = reportJournal({ journal: `${directory}/reports` });
    const input = {
      id: 'turn', conversationId: 'child', assistantId: 'assistant',
      executionMode: restrictedExecution, sharingClass: 'shared_only',
    } satisfies Pick<Turn, 'id' | 'conversationId' | 'assistantId' | 'executionMode' | 'sharingClass'>;
    journal.append(input, BridgeExample.Started, { threadId: 'shared-thread' });
    const output = journal.append(input, BridgeExample.Message,
      { messageId: 'reply', text: 'Shared answer' });
    strictEqual(output.threadId, 'shared-thread');
    const reopened = reportJournal({ journal: `${directory}/reports` });
    reopened.load();
    strictEqual(reopened.reports[1]?.threadId, 'shared-thread');
    const lostOutput = expect(wireReport(reopened.reports[1]));
    lostOutput.toMatchObject({
      type: OutcomeExample.OutputLost, threadId: 'shared-thread',
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it('keeps the admitted thread on shared output and lost-output recovery', keepsSharedOutputThread);

interface TerminalReasonCase {
  nativeError?: string;
  stop: boolean;
  status: string;
  refusedTool: boolean;
  reason: string;
}

const outputLimitError = 'stream disconnected before completion: '
  + 'Incomplete response returned, reason: max_output_tokens';

const terminalReasonCases: TerminalReasonCase[] = [
  { stop: false, status: OutcomeExample.Failed, refusedTool: false, reason: outputLimit,
    nativeError: outputLimitError },
  { stop: true, status: OutcomeExample.Failed, refusedTool: false, reason: stopped,
    nativeError: outputLimitError },
  { stop: false, status: OutcomeExample.Failed, refusedTool: false, reason: modelError,
    nativeError: 'Private provider text must not be saved' },
  { stop: true, status: OutcomeExample.Interrupted, refusedTool: false, reason: stopped },
  { stop: true, status: OutcomeExample.Failed, refusedTool: false, reason: stopped },
  { stop: true, status: OutcomeExample.Completed, refusedTool: false, reason: stopped },
  { stop: false, status: OutcomeExample.Failed, refusedTool: false, reason: modelError },
  { stop: false, status: OutcomeExample.Interrupted, refusedTool: false, reason: modelError },
  { stop: true, status: OutcomeExample.Interrupted, refusedTool: true, reason: refusedTool },
];

async function recordsTerminalReason(testCase: TerminalReasonCase)
{
  let executionMode: ExampleMode = memoryFreeExecution;
  if (testCase.refusedTool)
    executionMode = restrictedExecution;
  const test = modelFixture('gpt-6-luna', executionMode);
  try {
    await test.runner.start(test.input);
    if (testCase.stop) {
      await test.runner.interrupt({ turnId: 'turn', conversationId: 'chat' });
    }
    if (testCase.refusedTool) {
      test.runner.complete({ method: itemStartedMethod, params: {
        threadId: 'thread', item: { type: commandItem },
      } });
    }
    const turn = { id: nativeId, status: testCase.status };
    const error = testCase.nativeError;
    const outcome = error === undefined ? turn : { ...turn, error: { message: error } };
    const params = { threadId: 'thread', turn: outcome };
    const notification = { method: completionMethod, params };
    test.runner.complete(notification);
    const terminal = test.reports.at(-1)!;
    const failure = expect(terminal);
    failure.toMatchObject({ type: BridgeExample.Failed, reason: testCase.reason,
      nativeTermination: terminationProof });
    if (testCase.nativeError) {
      const encoded = JSON.stringify(terminal);
      ok(!encoded.includes(testCase.nativeError));
    }
    const reopened = reportJournal(test.driver);
    reopened.load();
    const replayed: BridgeReport[] = [];
    function send(report: BridgeReport)
    {
      replayed.push(report);
    }
    reopened.replay(0, new Map<number, SettleGrant>(), send);
    deepStrictEqual(replayed.at(-1), terminal);
  } finally {
    test.finish();
  }
}

it.each(terminalReasonCases)(
  'saves and replays the terminal cause: $status, Stop=$stop, refusal=$refusedTool',
  recordsTerminalReason,
);

async function explainsExecutionModeMismatch()
{
  const test = modelFixture('gpt-6-luna');
  try {
    const journal = reportJournal(test.driver);
    journal.append(test.input, BridgeExample.Started, { threadId: 'thread' });
    const input: Turn = { ...test.input, executionMode: restrictedExecution };
    function closeSocket()
    {}
    function send(report: BridgeReport)
    {
      test.reports.push(report);
    }
    const runner = turnRunner(test.driver, journal, send, closeSocket);
    await runner.start(input);
    deepStrictEqual(test.calls, []);
    const lastReport = expect(test.reports.at(-1));
    lastReport.toMatchObject({ type: BridgeExample.Failed, reason: modelError });
  } finally {
    test.finish();
  }
}

it('gives an execution-mode mismatch an explicit failure reason before running',
  explainsExecutionModeMismatch);

async function retriesFailedInterrupt()
{
  const test = modelFixture('gpt-6-luna');
  const originalRpc = test.rpc;
  let attempts = 0;
  async function rpc(method: string, params: JsonObject)
  {
    if (method === interruptTurn) {
      attempts++;
      if (attempts === 1)
        throw new Error('Interrupt unavailable');
    }
    return originalRpc(method, params);
  }
  test.driver.rpc = rpc;
  const stop = { turnId: 'turn', conversationId: 'chat', threadId: 'thread' };
  try {
    await test.runner.start(test.input);
    await rejects(test.runner.interrupt(stop), /Interrupt unavailable/);
    await test.runner.interrupt(stop);
    await test.runner.interrupt(stop);
    strictEqual(attempts, 2);
    await rejects(test.runner.renew('thread'), /Turn ended/);
  } finally {
    test.finish();
  }
}
it('retries a failed interrupt and shares the successful retry with later Stops',
  retriesFailedInterrupt);

function refusesListAsTerminalStatus()
{
  const turn = { id: nativeId, status: [OutcomeExample.Completed] };
  const evidence = nativeTurnTermination(turn, turn.id);
  deepStrictEqual(evidence, undefined);
}
it('requires a status string before recording proof of termination', refusesListAsTerminalStatus);

async function nativeCompletionEvidence(nativeTurnId: string, withArtifacts: boolean)
{
  const test = modelFixture('gpt-6-luna');
  if (withArtifacts) {
    function snapshot()
    {
      return Promise.resolve({});
    }
    function artifacts()
    {
      return Promise.resolve([]);
    }
    test.driver.artifactSnapshot = snapshot;
    test.driver.artifactList = artifacts;
  }
  try {
    await test.runner.start(test.input);
    const terminal = { method: completionMethod, params: {
      threadId: 'thread', turn: { id: nativeTurnId, status: OutcomeExample.Completed } } };
    test.runner.complete(terminal);
    function completed()
    {
      strictEqual(test.reports.at(-1)?.type, BridgeExample.Completed);
    }
    await vi.waitFor(completed);
    if (nativeTurnId === nativeId) {
      strictEqual(test.reports.at(-1)?.nativeTermination, terminationProof);
    } else {
      strictEqual(test.reports.at(-1)?.nativeTermination, undefined);
    }
    const restored = reportJournal(test.driver);
    restored.load();
    const stored = restored.reports.at(-1);
    const reported = test.reports.at(-1);
    strictEqual(stored?.nativeTermination, reported?.nativeTermination);
  } finally {
    test.finish();
  }
}
it.each([
  [nativeId, false], [nativeId, true], ['other-turn', false], ['other-turn', true],
] as const)('retains only matched native completion evidence for %s, artifacts=%s',
  nativeCompletionEvidence);

async function preservesModelAccessRefusal(status: string)
{
  const test = modelFixture('gpt-6-luna');
  function modelRefusal(turnId: string): typeof accessRefused
  {
    strictEqual(turnId, 'turn');
    return accessRefused;
  }
  Object.assign(test.driver, { modelRefusal });
  try {
    await test.runner.start(test.input);
    test.runner.complete({ method: completionMethod, params: {
      threadId: 'thread', turn: { id: nativeId, status,
        error: { message: 'Private native error' } },
    } });
    const lastReport = expect(test.reports.at(-1));
    lastReport.toMatchObject({
      type: BridgeExample.Failed, reason: accessRefused,
    });
    strictEqual(test.calls.length, 1);
    strictEqual(test.grants.length, 1);
    const restored = reportJournal(test.driver);
    restored.load();
    strictEqual(restored.reports.at(-1)?.reason, accessRefused);
    const encoded = JSON.stringify(restored.reports);
    ok(!encoded.includes('Private native error'));
  } finally {
    test.finish();
  }
}
it.each([OutcomeExample.Failed, OutcomeExample.Completed])(
  'keeps a gateway model access refusal after native %s without another call',
  preservesModelAccessRefusal);
