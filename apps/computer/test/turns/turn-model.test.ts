/** @file Exercise Computer model selection at initial admission, renewal and recovery. */
import { deepStrictEqual, ok } from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import type { JsonObject } from '../../src/json/message.types.ts';
import { reportJournal, wireReport, type BridgeReport } from '../../src/reports/report-journal.ts';
import { turnRunner } from '../../src/turns/turn-runner.ts';
import { nativeTurnTermination } from '../../src/turns/turn-outcome.ts';
import type { TurnDriver } from '../../src/turns/driver/turn-driver.types.ts';
import { readAcknowledgedGrant } from '../../src/turns/active/grant.ts';
import { GrantRequests } from '../../src/turns/active/grant-requests.ts';
import type { SettleGrant, TurnRunnerState } from '../../src/turns/active/runner.types.ts';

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
    expect(approved.token).toBe(token);
    expect(state.waiting.size).toBe(0);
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
    await expect(grant).rejects.toThrow('blocked');
    requests.expireRenewal(second.sequence);
    await expect(renewal).rejects.toThrow('No new turn pass');
    expect(state.waiting.size).toBe(0);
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
      expect(acknowledge).toThrow('Invalid ack');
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

function modelFixture(initialModel: ModelExample, executionMode: 'restricted' | 'memory_free'
  = 'memory_free') {
  const directory = mkdtempSync(`${tmpdir()}/turn-model-`);
  const calls: JsonObject[] = [];
  const grants: string[] = [];
  const reports: BridgeReport[] = [];
  let model = initialModel;
  function rpc(method: string, params: JsonObject) {
    if (method === 'turn/start') {
      calls.push(params);
    }
    return Promise.resolve({ thread: { id: 'thread', ephemeral: true, path: null },
      turn: { id: 'codex-turn' } });
  }
  function grant(_thread: string, _conversation: string, token: string) {
    if (token) {
      grants.push(token);
    }
    return Promise.resolve();
  }
  function credential() {
    return { value: 'computer', expiresAt: Date.now() + 60_000 };
  }
  function close() {}
  function send(report: BridgeReport) {
    reports.push(report);
    function acknowledge() {
      const reply = { token: 'fresh', expiresAt: Date.now() + 60_000, model };
      runner.acknowledge(report.sequence, reply);
    }
    if (report.type === 'agent.turn_started') {
      queueMicrotask(acknowledge);
    }
  }
  function keepSessionOpen() {}
  const closed = new Promise<void>(keepSessionOpen);
  function privateSession() {
    return Promise.resolve({ rpc, close, closed });
  }
  const driver: TurnDriver = { rpc, grant, credential, privateSession,
    journal: `${directory}/reports` };
  const journal = reportJournal(driver);
  const runner = turnRunner(driver, journal, send, close);
  const input = {
    id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    executionMode, text: 'Hello', token: 'initial',
    expiresAt: Date.now() + 60_000, taskKind: 'chat_turn', omittedAttachments: 0,
  };
  function setModel(next: string | undefined) {
    model = next;
  }
  function finish() {
    runner.complete({ method: 'turn/completed', params: {
      threadId: 'thread', turn: { status: 'completed' },
    } });
    rmSync(directory, { recursive: true, force: true });
  }
  return { runner, input, calls, grants, reports, setModel, finish, driver };
}

async function refusesInvalidModel(model: ModelExample) {
  const test = modelFixture(model);
  try {
    await test.runner.start(test.input);
    expect(test.calls).toHaveLength(0);
    expect(test.grants).toHaveLength(0);
    expect(test.reports.at(-1)?.type).toBe('agent.turn_failed');
  } finally {
    test.finish();
  }
}
it.each(['', null, 42, {}, 'x'.repeat(201), 'model\nother'])(
  'refuses an invalid acknowledged model %j before granting or executing', refusesInvalidModel);

async function refusesChangedRenewal(model: string | undefined) {
  const test = modelFixture('gpt-6-luna');
  try {
    await test.runner.start(test.input);
    expect(test.calls[0]).toMatchObject({ model: 'gpt-6-luna' });
    test.setModel(model);
    await expect(test.runner.renew('thread')).rejects.toThrow('Turn model changed');
    expect(test.grants).toHaveLength(1);
    expect(test.calls).toHaveLength(1);
    test.setModel('gpt-6-luna');
    await test.runner.renew('thread');
    expect(test.grants).toHaveLength(2);
    expect(test.calls).toHaveLength(1);
  } finally {
    test.finish();
  }
}
it.each(['gpt-6.1-sol', undefined])(
  'refuses a renewed model %j that differs from the running turn', refusesChangedRenewal);

async function keepsLegacyTaskModel() {
  const test = modelFixture(undefined);
  try {
    await test.runner.start(test.input);
    expect(test.calls[0]).toMatchObject({ model: 'gpt-6.1-sol' });
    await test.runner.renew('thread');
    expect(test.grants).toHaveLength(2);
    expect(test.calls).toHaveLength(1);
  } finally {
    test.finish();
  }
}
it('keeps task-table selection and renewal when an older server omits the model',
  keepsLegacyTaskModel);

async function doesNotRepeatAnAdmittedSharedTurnAfterRestart() {
  const directory = mkdtempSync(`${tmpdir()}/shared-turn-restart-`);
  const journalPath = `${directory}/reports`;
  const firstJournal = reportJournal({ journal: journalPath });
  firstJournal.append({ id: 'turn', conversationId: 'child', assistantId: 'assistant',
    executionMode: 'restricted', sharingClass: 'shared_only' }, 'agent.turn_started', {
    threadId: 'thread',
  });
  const reopenedJournal = reportJournal({ journal: journalPath });
  reopenedJournal.load();
  const calls: string[] = [];
  const reports: BridgeReport[] = [];
  function rpc(method: string) {
    calls.push(method);
    return Promise.resolve({});
  }
  function grant() {
    return Promise.resolve();
  }
  function credential() {
    return { value: 'computer', expiresAt: Date.now() + 60_000 };
  }
  function closeSocket() {}
  const driver: TurnDriver = {
    rpc,
    grant,
    credential,
    journal: journalPath,
  };
  function send(report: BridgeReport) {
    reports.push(report);
  }
  const runner = turnRunner(driver, reopenedJournal, send, closeSocket);
  const input = {
    id: 'turn', conversationId: 'child', assistantId: 'assistant', requesterId: 'bob',
    executionMode: 'restricted' as const, sharingClass: 'shared_only' as const,
    text: 'new child turn', token: 'token', expiresAt: Date.now() + 60_000,
    taskKind: 'chat_turn', omittedAttachments: 0,
  };

  try {
    expect(reopenedJournal.reports[0]?.sharingClass).toBe('shared_only');
    expect(reopenedJournal.reports).toMatchObject([
      { type: 'agent.turn_started', turnId: 'turn' },
      { type: 'agent.turn_failed', turnId: 'turn' },
    ]);
    reopenedJournal.replay(0, new Map<number, SettleGrant>(), send);
    expect(reports).toMatchObject([
      { type: 'agent.turn_started', sharingClass: 'shared_only' },
      { type: 'agent.turn_failed' },
    ]);
    await runner.start(input);
    expect(calls).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it('fails an admitted shared turn on restart without dispatching it again',
  doesNotRepeatAnAdmittedSharedTurnAfterRestart);

function keepsSharedOutputThread() {
  const directory = mkdtempSync(`${tmpdir()}/shared-output-thread-`);
  try {
    const journal = reportJournal({ journal: `${directory}/reports` });
    const input = { id: 'turn', conversationId: 'child', assistantId: 'assistant',
      executionMode: 'restricted' as const, sharingClass: 'shared_only' as const };
    journal.append(input, 'agent.turn_started', { threadId: 'shared-thread' });
    const output = journal.append(input, 'agent.message_completed',
      { messageId: 'reply', text: 'Shared answer' });
    expect(output.threadId).toBe('shared-thread');
    const reopened = reportJournal({ journal: `${directory}/reports` });
    reopened.load();
    expect(reopened.reports[1]?.threadId).toBe('shared-thread');
    expect(wireReport(reopened.reports[1]!)).toMatchObject({
      type: 'agent.output_lost', threadId: 'shared-thread',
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
  { stop: false, status: 'failed', refusedTool: false, reason: 'model_output_limit',
    nativeError: outputLimitError },
  { stop: true, status: 'failed', refusedTool: false, reason: 'stop_interrupted',
    nativeError: outputLimitError },
  { stop: false, status: 'failed', refusedTool: false, reason: 'model_error',
    nativeError: 'Private provider text must not be saved' },
  { stop: true, status: 'interrupted', refusedTool: false, reason: 'stop_interrupted' },
  { stop: true, status: 'failed', refusedTool: false, reason: 'stop_interrupted' },
  { stop: true, status: 'completed', refusedTool: false, reason: 'stop_interrupted' },
  { stop: false, status: 'failed', refusedTool: false, reason: 'model_error' },
  { stop: false, status: 'interrupted', refusedTool: false, reason: 'model_error' },
  { stop: true, status: 'interrupted', refusedTool: true, reason: 'restricted_tool_refused' },
];

async function recordsTerminalReason(testCase: TerminalReasonCase) {
  let executionMode: 'restricted' | 'memory_free' = 'memory_free';
  if (testCase.refusedTool) executionMode = 'restricted';
  const test = modelFixture('gpt-6-luna', executionMode);
  try {
    await test.runner.start(test.input);
    if (testCase.stop) {
      await test.runner.interrupt({ turnId: 'turn', conversationId: 'chat' });
    }
    if (testCase.refusedTool) {
      test.runner.complete({ method: 'item/started', params: {
        threadId: 'thread', item: { type: 'commandExecution' },
      } });
    }
    const turn = { id: 'codex-turn', status: testCase.status };
    const error = testCase.nativeError;
    const outcome = error === undefined ? turn : { ...turn, error: { message: error } };
    const params = { threadId: 'thread', turn: outcome };
    const notification = { method: 'turn/completed', params };
    test.runner.complete(notification);
    const terminal = test.reports.at(-1)!;
    expect(terminal).toMatchObject({ type: 'agent.turn_failed', reason: testCase.reason,
      nativeTermination: 'turn_completed' });
    if (testCase.nativeError) {
      expect(JSON.stringify(terminal)).not.toContain(testCase.nativeError);
    }
    const reopened = reportJournal(test.driver);
    reopened.load();
    const replayed: BridgeReport[] = [];
    function send(report: BridgeReport) {
      replayed.push(report);
    }
    reopened.replay(0, new Map<number, SettleGrant>(), send);
    expect(replayed.at(-1)).toEqual(terminal);
  } finally {
    test.finish();
  }
}

it.each(terminalReasonCases)(
  'saves and replays the terminal cause: $status, Stop=$stop, refusal=$refusedTool',
  recordsTerminalReason,
);

async function explainsExecutionModeMismatch() {
  const test = modelFixture('gpt-6-luna');
  try {
    const journal = reportJournal(test.driver);
    journal.append(test.input, 'agent.turn_started', { threadId: 'thread' });
    const input = { ...test.input, executionMode: 'restricted' as const };
    function closeSocket() {}
    function send(report: BridgeReport) {
      test.reports.push(report);
    }
    const runner = turnRunner(test.driver, journal, send, closeSocket);
    await runner.start(input);
    expect(test.calls).toEqual([]);
    expect(test.reports.at(-1)).toMatchObject({ type: 'agent.turn_failed', reason: 'model_error' });
  } finally {
    test.finish();
  }
}

it('gives an execution-mode mismatch an explicit failure reason before running',
  explainsExecutionModeMismatch);

async function retriesFailedInterrupt() {
  const test = modelFixture('gpt-6-luna');
  const originalRpc = test.driver.rpc.bind(test.driver);
  let attempts = 0;
  async function rpc(method: string, params: JsonObject) {
    if (method === 'turn/interrupt') {
      attempts++;
      if (attempts === 1) throw new Error('Interrupt unavailable');
    }
    return originalRpc(method, params);
  }
  test.driver.rpc = rpc;
  const stop = { turnId: 'turn', conversationId: 'chat', threadId: 'thread' };
  try {
    await test.runner.start(test.input);
    await expect(test.runner.interrupt(stop)).rejects.toThrow('Interrupt unavailable');
    await test.runner.interrupt(stop);
    await test.runner.interrupt(stop);
    expect(attempts).toBe(2);
    await expect(test.runner.renew('thread')).rejects.toThrow('Turn ended');
  } finally {
    test.finish();
  }
}
it('retries a failed interrupt and shares the successful retry with later Stops',
  retriesFailedInterrupt);

function refusesListAsTerminalStatus()
{
  const turn = { id: 'codex-turn', status: ['completed'] };
  const evidence = nativeTurnTermination(turn, turn.id);
  deepStrictEqual(evidence, undefined);
}
it('requires a status string before recording proof of termination', refusesListAsTerminalStatus);

async function nativeCompletionEvidence(nativeTurnId: string, withArtifacts: boolean) {
  const test = modelFixture('gpt-6-luna');
  if (withArtifacts) {
    function snapshot() {
      return Promise.resolve({});
    }
    function artifacts() {
      return Promise.resolve([]);
    }
    test.driver.artifactSnapshot = snapshot;
    test.driver.artifactList = artifacts;
  }
  try {
    await test.runner.start(test.input);
    const terminal = { method: 'turn/completed', params: {
      threadId: 'thread', turn: { id: nativeTurnId, status: 'completed' } } };
    test.runner.complete(terminal);
    function completed() {
      expect(test.reports.at(-1)?.type).toBe('agent.turn_completed');
    }
    await vi.waitFor(completed);
    if (nativeTurnId === 'codex-turn') {
      expect(test.reports.at(-1)?.nativeTermination).toBe('turn_completed');
    } else {
      expect(test.reports.at(-1)?.nativeTermination).toBeUndefined();
    }
    const restored = reportJournal(test.driver);
    restored.load();
    expect(restored.reports.at(-1)?.nativeTermination)
      .toBe(test.reports.at(-1)?.nativeTermination);
  } finally {
    test.finish();
  }
}
it.each([
  ['codex-turn', false], ['codex-turn', true], ['other-turn', false], ['other-turn', true],
] as const)('retains only matched native completion evidence for %s, artifacts=%s',
  nativeCompletionEvidence);

async function preservesModelAccessRefusal(status: string) {
  const test = modelFixture('gpt-6-luna');
  function modelRefusal(turnId: string) {
    expect(turnId).toBe('turn');
    return 'model_access_refused' as const;
  }
  Object.assign(test.driver, { modelRefusal });
  try {
    await test.runner.start(test.input);
    test.runner.complete({ method: 'turn/completed', params: {
      threadId: 'thread', turn: { id: 'codex-turn', status,
        error: { message: 'Private native error' } },
    } });
    expect(test.reports.at(-1)).toMatchObject({
      type: 'agent.turn_failed', reason: 'model_access_refused',
    });
    expect(test.calls).toHaveLength(1);
    expect(test.grants).toHaveLength(1);
    const restored = reportJournal(test.driver);
    restored.load();
    expect(restored.reports.at(-1)?.reason).toBe('model_access_refused');
    expect(JSON.stringify(restored.reports)).not.toContain('Private native error');
  } finally {
    test.finish();
  }
}
it.each(['failed', 'completed'])(
  'keeps a gateway model access refusal after native %s without another call',
  preservesModelAccessRefusal);
