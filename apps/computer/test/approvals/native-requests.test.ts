/** @file Verify each native approval reply and match it to the original Codex request. */

import { expect, it, vi } from 'vitest';
import { jsonObject } from '../../src/json/message.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import capture from '../fixtures/codex-0.159.2-on-request.json' with { type: 'json' };
import saved from '../fixtures/codex-0.159.2-saved-thread.json' with { type: 'json' };
import { fixture } from '../bridge/bridge-gate-fixture.ts';
import { nativeRequests } from '../../src/turns/threads/native-requests.ts';

/** Exercise each supported method and the fallback for a future client. */
const NativeMethod = {
  Command: 'item/commandExecution/requestApproval',
  File: 'item/fileChange/requestApproval',
  Elicitation: 'mcpServer/elicitation/request',
  Start: 'turn/start',
  Completed: 'turn/completed',
  Future: 'future/request',
} as const;

/** Keep the recorded replies independent of the Computer implementation. */
const NativeDecision = {
  Accept: 'accept',
  Decline: 'decline',
  Rejected: 'rejected',
} as const;

/** Check how Codex labels each captured request. */
const RequestKind = {
  Mcp: 'mcp_tool_call',
  Command: 'command',
  File: 'file_change',
  Other: 'other',
} as const;

/** Exercise a request arriving outside the active turn. */
const TurnState = {
  Absent: 'absent',
  Ended: 'ended',
  Gated: 'gated',
  Private: 'private',
} as const;

/** Each mutation must make the saved evidence fail its checks. */
const CaptureChange = {
  RequestId: 'request id',
  Method: 'request method',
  Kind: 'request kind',
  ReplyId: 'reply id',
  AcceptedReply: 'accepted reply',
  Count: 'observation count',
  Continuation: 'continuation',
  DecisionName: 'decision name',
  DecisionId: 'decision id',
} as const;

const privateMarker = 'PRIVATE_NATIVE_MARKER';

const allRequests = 'all';

function messageLog()
{
  const messages: JsonObject[] = [];
  function record(message: object)
  {
    const received = jsonObject(message);
    messages.push(received);
  }
  return { messages, record };
}

function answersCapturedRequests() {
  expect(capture.nativeRequests.length).toBeGreaterThan(0);
  const { messages: replies, record: send } = messageLog();
  const { messages: reports, record } = messageLog();
  const handle = nativeRequests(send, record);
  for (const entry of capture.nativeRequests) {
    expect(handle(entry.message)).toBe(true);
    expect(handle(entry.message)).toBe(true);
    expect(replies.at(-1)).toEqual(entry.reply);
  }
  expect(replies).toHaveLength(capture.nativeRequests.length);
  expect(reports).toHaveLength(replies.length);
  expect(handle({ method: NativeMethod.Completed, params: {} })).toBe(false);
  const futureRequest = { id: 'unknown', method: NativeMethod.Future, params: {} };
  handle(futureRequest);
  handle(futureRequest);
  expect(replies.at(-1)).toEqual({ id: 'unknown', error: {
    code: -32601, message: 'Native request is not supported',
  } });
  expect(replies).toHaveLength(capture.nativeRequests.length + 1);
}
it('answers real captured requests and unknown methods exactly once per id', answersCapturedRequests);

function refusesPrivateRequests() {
  const { messages: replies, record: send } = messageLog();
  function report() {}
  const handle = nativeRequests(send, report, true);
  const request = { id: 1, method: NativeMethod.Command, params: {} };
  handle(request);
  handle(request);
  expect(replies).toEqual([{ id: 1, error: {
    code: -32601, message: 'Not available in a private turn',
  } }]);
}
it('keeps one unsupported reply for a private session', refusesPrivateRequests);

function acceptsOnlyApprovedPrivateConsent() {
  const { messages: replies, record: send } = messageLog();
  const { messages: reports, record: report } = messageLog();
  function permit(message: object)
  {
    const request = jsonObject(message);
    return request['id'] === 1;
  }
  const handle = nativeRequests(send, report, true, permit);
  const request = { id: 1, method: NativeMethod.Elicitation, params: {} };
  const other = { id: 2, method: NativeMethod.Elicitation, params: {} };
  handle(request);
  handle(request);
  handle(other);
  expect(replies).toEqual([
    { id: 1, result: { action: NativeDecision.Accept } },
    { id: 2, error: { code: -32601, message: 'Not available in a private turn' } },
  ]);
  expect(reports).toEqual([other]);
}
it('accepts only private consent selected by the session', acceptsOnlyApprovedPrivateConsent);

async function answersWithoutActiveTurn(state: string) {
  const test = await fixture();
  const { messages: replies, record: send } = messageLog();
  const handle = nativeRequests(send, test.channel.notification, state === TurnState.Private);
  const stdout = vi.spyOn(process.stdout, 'write');
  const stderr = vi.spyOn(process.stderr, 'write');
  try {
    if (state === TurnState.Ended || state === TurnState.Gated) {
      test.start('first');
      function started() { expect(test.calls).toContain('turn/start:thread-1'); }
      await vi.waitFor(started);
      if (state === TurnState.Ended) test.finish('thread-1');
      else test.send(await test.signedGate());
      await test.flush();
    }
    const request = { id: 23, method: NativeMethod.Command, params: {
      threadId: 'thread-1', turnId: 'codex-thread-1', command: privateMarker,
    } };
    handle(request);
    handle(request);
    await test.flush();
    if (state === TurnState.Private) {
      expect(replies).toEqual([{ id: 23, error: {
        code: -32601, message: 'Not available in a private turn',
      } }]);
    } else {
      expect(replies).toEqual([{ id: 23, result: { decision: NativeDecision.Decline } }]);
    }
    expect(JSON.stringify(test.frames)).not.toContain('agent.native_request_refused');
    expect(JSON.stringify(test.frames)).not.toContain(privateMarker);
    expect(JSON.stringify(stdout.mock.calls)).not.toContain(privateMarker);
    expect(JSON.stringify(stderr.mock.calls)).not.toContain(privateMarker);
    test.finish('thread-1');
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
    await test.close();
  }
}
it.each(Object.values(TurnState))(
  'answers once without recording when the turn is %s', answersWithoutActiveTurn);

function ignoresNonStringMethod() {
  const { messages: replies, record: send } = messageLog();
  const { messages: reports, record: report } = messageLog();
  const handle = nativeRequests(send, report);
  expect(handle({ id: 31, method: 42 })).toBe(false);
  expect(replies).toHaveLength(0);
  expect(reports).toHaveLength(0);
  expect(handle({ id: 31, method: NativeMethod.Future })).toBe(true);
  expect(replies).toHaveLength(1);
}
it('ignores a non-string method without consuming its request id', ignoresNonStringMethod);

function capturesProductionPatchTool() {
  function isPatch(observation: (typeof capture.observations)[number]) {
    return observation.name === RequestKind.File;
  }
  const patch = capture.observations.find(isPatch);
  expect(patch?.offeredTools).toContain('apply_patch');
}
it('captures the production patch tool offered by the routed model', capturesProductionPatchTool);

type SavedRequest = (typeof saved.nativeRequests)[number];
const expectedSavedRequests = [
  { stage: 'mcp', id: 0, method: NativeMethod.Elicitation, kind: RequestKind.Mcp },
  { stage: 'loaded_resume_mcp', id: 1, method: NativeMethod.Elicitation, kind: RequestKind.Mcp },
  { stage: 'reloaded_mcp', id: 2, method: NativeMethod.Elicitation, kind: RequestKind.Mcp },
  { stage: 'loaded_accept', id: 3, method: NativeMethod.Elicitation, kind: RequestKind.Mcp },
  { stage: 'reloaded_accept', id: 4, method: NativeMethod.Elicitation, kind: RequestKind.Mcp },
  { stage: 'fixture_escalated_shell', id: 5,
    method: NativeMethod.Command, kind: RequestKind.Command },
  { stage: 'fixture_file_change', id: 6,
    method: NativeMethod.File, kind: RequestKind.File },
];

function checkSavedObservation(captured: typeof saved, entry: SavedRequest) {
  function matches(observation: (typeof saved.observations)[number]) {
    return observation.name === entry.stage;
  }
  const observations = captured.observations.filter(matches);
  expect(observations).toHaveLength(1);
  const observation = observations[0]!;
  expect(observation).toMatchObject({ result: 'PASS', requests: 1 });
  expect(observation.continuation).toHaveLength(1);
  expect(observation.continuation[0]?.call_id).toBe(`call_${entry.stage}`);
  const continuation = JSON.stringify(observation.continuation);
  if (entry.stage.endsWith('_accept')) {
    expect(continuation).toContain('The turn could not get a new pass. Nothing was sent.');
  } else if (entry.message.method === NativeMethod.Elicitation) {
    expect(continuation).toContain('user rejected MCP tool call');
  } else {
    expect(observation.markerPresent).toBe(false);
    expect(continuation).toContain('rejected by user');
  }
  function startsTurn(rpc: (typeof saved.rpc)[number]) {
    return rpc.stage === entry.stage && rpc.method === NativeMethod.Start;
  }
  const starts = captured.rpc.filter(startsTurn);
  expect(starts).toHaveLength(1);
  expect(starts[0]?.params.threadId).toBe(entry.message.params.threadId);
}

function checkSavedDecision(captured: typeof saved, entry: SavedRequest) {
  function matches(decision: (typeof saved.gatewayAsk.decisions)[number]) {
    return decision.name === entry.stage;
  }
  const decisions = captured.gatewayAsk.decisions.filter(matches);
  expect(decisions).toHaveLength(1);
  const decision = decisions[0]!;
  expect(decision).toMatchObject({ decision: NativeDecision.Rejected, beforeDecision: 0,
    afterDecision: 0, nativeRequestId: entry.message.id,
    threadId: entry.message.params.threadId, turnId: entry.message.params.turnId });
  expect(decision.approvalId).toMatch(/^[a-f0-9]{64}$/u);
}

function checksSavedCapture(captured: typeof saved) {
  expect(captured.nativeRequests).toHaveLength(expectedSavedRequests.length);
  const { messages: replies, record: send } = messageLog();
  const { messages: reports, record } = messageLog();
  const handle = nativeRequests(send, record);
  for (const expected of expectedSavedRequests) {
    function matches(entry: SavedRequest) {
      return entry.stage === expected.stage;
    }
    const entries = captured.nativeRequests.filter(matches);
    expect(entries).toHaveLength(1);
    const entry = entries[0]!;
    expect(entry.message).toMatchObject({ id: expected.id, method: expected.method });
    const params = entry.message.params;
    if (expected.kind === RequestKind.Mcp) {
      expect(params._meta?.codex_approval_kind).toBe(expected.kind);
      expect(params.serverName).toBe('oc_aaaaaaaaaa');
    } else if (expected.kind === RequestKind.Command) {
      expect(params.kind).toBe(expected.kind);
    } else {
      expect(params.itemId).toBe('call_fixture_file_change');
      expect(params.kind).toBeUndefined();
    }
    expect(entry.repliesPerId).toBe(1);
    checkSavedObservation(captured, entry);
    if (entry.stage.endsWith('_accept')) {
      expect(entry.reply).toEqual({ id: entry.message.id, result: { action: NativeDecision.Accept } });
      checkSavedDecision(captured, entry);
      continue;
    }
    const before = replies.length;
    expect(handle(entry.message)).toBe(true);
    expect(handle(entry.message)).toBe(true);
    expect(replies).toHaveLength(before + 1);
    expect(replies.at(-1)).toEqual(entry.reply);
    expect(reports).toHaveLength(replies.length);
    expect(reports.at(-1)).toEqual(entry.message);
  }
  for (const observation of captured.observations) {
    function matches(entry: SavedRequest) {
      return entry.stage === observation.name;
    }
    const requests = captured.nativeRequests.filter(matches);
    expect(observation.requests).toBe(requests.length);
  }
  expect(captured.gatewayAsk).toMatchObject({ result: 'PASS',
    beforeDecision: 0, afterDecision: 0 });
  expect(captured.gatewayAsk.decisions).toHaveLength(2);
  const approvalIds = new Set<string>();
  for (const decision of captured.gatewayAsk.decisions) {
    approvalIds.add(decision.approvalId);
  }
  expect(approvalIds.size).toBe(2);
}
function checksCommittedSavedCapture() {
  checksSavedCapture(saved);
}
it('replays real fixture declines once and keeps both saved-thread calls behind Ask',
  checksCommittedSavedCapture);

function rejectsMissingSavedRequests(stage: string) {
  const incomplete = structuredClone(saved);
  function keepRequest(entry: (typeof saved.nativeRequests)[number]) {
    return stage !== allRequests && entry.stage !== stage;
  }
  incomplete.nativeRequests = incomplete.nativeRequests.filter(keepRequest);
  function checkIncompleteCapture() {
    checksSavedCapture(incomplete);
  }
  expect(checkIncompleteCapture).toThrow();
}
it.each([allRequests, 'mcp', 'loaded_resume_mcp', 'reloaded_mcp', 'loaded_accept',
  'reloaded_accept', 'fixture_escalated_shell', 'fixture_file_change'])(
  'rejects a saved capture missing %s requests', rejectsMissingSavedRequests);

function rejectsChangedSavedEvidence(change: string) {
  const changed = structuredClone(saved);
  const request = changed.nativeRequests[0]!;
  const observation = changed.observations[0]!;
  const decision = changed.gatewayAsk.decisions[0]!;
  switch (change) {
    case CaptureChange.RequestId:
      request.message.id = 99;
      request.reply.id = 99;
      break;
    case CaptureChange.Method:
      request.message.method = NativeMethod.Future;
      break;
    case CaptureChange.Kind:
      request.message.params._meta!.codex_approval_kind = RequestKind.Other;
      break;
    case CaptureChange.ReplyId:
      changed.nativeRequests[3]!.reply.id = 99;
      break;
    case CaptureChange.AcceptedReply:
      changed.nativeRequests[3]!.reply.result!.action = NativeDecision.Decline;
      break;
    case CaptureChange.Count:
      observation.requests = 0;
      break;
    case CaptureChange.Continuation:
      observation.continuation = changed.observations[7]!.continuation;
      break;
    case CaptureChange.DecisionName:
      decision.name = 'reloaded_accept';
      break;
    case CaptureChange.DecisionId:
      decision.approvalId = '';
      break;
    default:
      throw new Error('Unknown fixture mutation');
  }
  function checkChangedCapture() {
    checksSavedCapture(changed);
  }
  expect(checkChangedCapture).toThrow();
}
it.each(Object.values(CaptureChange))(
  'rejects changed saved %s evidence', rejectsChangedSavedEvidence);
