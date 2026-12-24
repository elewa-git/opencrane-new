/** @file Verify each native approval reply and match it to the original Codex request. */

import { assert, expect, it, vi } from 'vitest';
import { jsonObject } from '../../src/json/message.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import capture from '../fixtures/codex-0.159.2-on-request.json' with { type: 'json' };
import saved from '../fixtures/codex-0.159.2-saved-thread.json' with { type: 'json' };
import { fixture } from '../bridge/bridge-gate-fixture.ts';
import { nativeRequests } from '../../src/turns/threads/native-requests.ts';

/** Exercise each supported method and the fallback for a future client. */
const NativeMethod = {
  Execute: 'item/commandExecution/requestApproval',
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
  Shell: 'command',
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
  Category: 'request kind',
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

function answersCapturedRequests()
{
  assert.isAbove(capture.nativeRequests.length, 0);
  const { messages: replies, record: send } = messageLog();
  const { messages: reports, record } = messageLog();
  const handle = nativeRequests(send, record);
  for (const entry of capture.nativeRequests) {
    assert.strictEqual(handle(entry.message), true);
    assert.strictEqual(handle(entry.message), true);
    assert.deepEqual(replies.at(-1), entry.reply);
  }
  assert.lengthOf(replies, capture.nativeRequests.length);
  assert.lengthOf(reports, replies.length);
  assert.strictEqual(handle({ method: NativeMethod.Completed, params: {} }), false);
  const futureRequest = { id: 'unknown', method: NativeMethod.Future, params: {} };
  handle(futureRequest);
  handle(futureRequest);
  assert.deepEqual(replies.at(-1), { id: 'unknown', error: {
    code: -32601, message: 'Native request is not supported',
  } });
  assert.lengthOf(replies, capture.nativeRequests.length + 1);
}
it('answers real captured requests and unknown methods exactly once per id', answersCapturedRequests);

function refusesPrivateRequests()
{
  const { messages: replies, record: send } = messageLog();
  function report()
  {
  }
  const handle = nativeRequests(send, report, true);
  const request = { id: 1, method: NativeMethod.Execute, params: {} };
  handle(request);
  handle(request);
  assert.deepEqual(replies, [{ id: 1, error: {
    code: -32601, message: 'Not available in a private turn',
  } }]);
}
it('keeps one unsupported reply for a private session', refusesPrivateRequests);

function acceptsOnlyApprovedPrivateConsent()
{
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
  assert.deepEqual(replies, [
    { id: 1, result: { action: NativeDecision.Accept } },
    { id: 2, error: { code: -32601, message: 'Not available in a private turn' } },
  ]);
  assert.deepEqual(reports, [other]);
}
it('accepts only private consent selected by the session', acceptsOnlyApprovedPrivateConsent);

async function answersWithoutActiveTurn(state: string)
{
  const test = await fixture();
  const { messages: replies, record: send } = messageLog();
  const handle = nativeRequests(send, test.channel.notification, state === TurnState.Private);
  const stdout = vi.spyOn(process.stdout, 'write');
  const stderr = vi.spyOn(process.stderr, 'write');
  try {
    if (state === TurnState.Ended || state === TurnState.Gated) {
      test.start('first');
      function started()
      {
        assert.include(test.calls, 'turn/start:thread-1');
      }
      await vi.waitFor(started);
      if (state === TurnState.Ended)
        test.finish('thread-1');
      else
        test.send(await test.signedGate());
      await test.flush();
    }
    const request = { id: 23, method: NativeMethod.Execute, params: {
      threadId: 'thread-1', turnId: 'codex-thread-1', command: privateMarker,
    } };
    handle(request);
    handle(request);
    await test.flush();
    if (state === TurnState.Private) {
      assert.deepEqual(replies, [{ id: 23, error: {
        code: -32601, message: 'Not available in a private turn',
      } }]);
    } else {
      assert.deepEqual(replies, [{ id: 23, result: { decision: NativeDecision.Decline } }]);
    }
    assert.notInclude(JSON.stringify(test.frames), 'agent.native_request_refused');
    assert.notInclude(JSON.stringify(test.frames), privateMarker);
    assert.notInclude(JSON.stringify(stdout.mock.calls), privateMarker);
    assert.notInclude(JSON.stringify(stderr.mock.calls), privateMarker);
    test.finish('thread-1');
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
    await test.close();
  }
}
it.each(Object.values(TurnState))(
  'answers once without recording when the turn is %s', answersWithoutActiveTurn);

function ignoresNonStringMethod()
{
  const { messages: replies, record: send } = messageLog();
  const { messages: reports, record: report } = messageLog();
  const handle = nativeRequests(send, report);
  assert.strictEqual(handle({ id: 31, method: 42 }), false);
  assert.lengthOf(replies, 0);
  assert.lengthOf(reports, 0);
  assert.strictEqual(handle({ id: 31, method: NativeMethod.Future }), true);
  assert.lengthOf(replies, 1);
}
it('ignores a non-string method without consuming its request id', ignoresNonStringMethod);

function capturesProductionPatchTool()
{
  function isPatch(observation: (typeof capture.observations)[number])
  {
    return observation.name === RequestKind.File;
  }
  const patch = capture.observations.find(isPatch);
  assert.isDefined(patch);
  assert.include(patch.offeredTools, 'apply_patch');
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
    method: NativeMethod.Execute, kind: RequestKind.Shell },
  { stage: 'fixture_file_change', id: 6,
    method: NativeMethod.File, kind: RequestKind.File },
];

function checkSavedObservation(captured: typeof saved, entry: SavedRequest)
{
  function matches(observation: (typeof saved.observations)[number])
  {
    return observation.name === entry.stage;
  }
  const observations = captured.observations.filter(matches);
  assert.lengthOf(observations, 1);
  const observation = observations[0]!;
  const observed = expect(observation);
  observed.toMatchObject({ result: 'PASS', requests: 1 });
  assert.lengthOf(observation.continuation, 1);
  assert.strictEqual(observation.continuation[0]?.call_id, `call_${entry.stage}`);
  const continuation = JSON.stringify(observation.continuation);
  if (entry.stage.endsWith('_accept')) {
    assert.include(continuation, 'The turn could not get a new pass. Nothing was sent.');
  } else if (entry.message.method === NativeMethod.Elicitation) {
    assert.include(continuation, 'user rejected MCP tool call');
  } else {
    assert.strictEqual(observation.markerPresent, false);
    assert.include(continuation, 'rejected by user');
  }
  function startsTurn(rpc: (typeof saved.rpc)[number])
  {
    return rpc.stage === entry.stage && rpc.method === NativeMethod.Start;
  }
  const starts = captured.rpc.filter(startsTurn);
  assert.lengthOf(starts, 1);
  assert.strictEqual(starts[0]?.params.threadId, entry.message.params.threadId);
}

function checkSavedDecision(captured: typeof saved, entry: SavedRequest)
{
  function matches(decision: (typeof saved.gatewayAsk.decisions)[number])
  {
    return decision.name === entry.stage;
  }
  const decisions = captured.gatewayAsk.decisions.filter(matches);
  assert.lengthOf(decisions, 1);
  const decision = decisions[0]!;
  const review = expect(decision);
  review.toMatchObject({ decision: NativeDecision.Rejected, beforeDecision: 0,
    afterDecision: 0, nativeRequestId: entry.message.id,
    threadId: entry.message.params.threadId, turnId: entry.message.params.turnId });
  assert.match(decision.approvalId, /^[a-f0-9]{64}$/u);
}

function checksSavedCapture(captured: typeof saved)
{
  assert.lengthOf(captured.nativeRequests, expectedSavedRequests.length);
  const { messages: replies, record: send } = messageLog();
  const { messages: reports, record } = messageLog();
  const handle = nativeRequests(send, record);
  for (const expected of expectedSavedRequests) {
    function matches(entry: SavedRequest)
    {
      return entry.stage === expected.stage;
    }
    const entries = captured.nativeRequests.filter(matches);
    assert.lengthOf(entries, 1);
    const entry = entries[0]!;
    const capturedRequest = expect(entry.message);
    capturedRequest.toMatchObject({ id: expected.id, method: expected.method });
    const params = entry.message.params;
    if (expected.kind === RequestKind.Mcp) {
      assert.strictEqual(params._meta?.codex_approval_kind, expected.kind);
      assert.strictEqual(params.serverName, 'oc_aaaaaaaaaa');
    } else if (expected.kind === RequestKind.Shell) {
      assert.strictEqual(params.kind, expected.kind);
    } else {
      assert.strictEqual(params.itemId, 'call_fixture_file_change');
      assert.isUndefined(params.kind);
    }
    assert.strictEqual(entry.repliesPerId, 1);
    checkSavedObservation(captured, entry);
    if (entry.stage.endsWith('_accept')) {
      assert.deepEqual(entry.reply, { id: entry.message.id, result: { action: NativeDecision.Accept } });
      checkSavedDecision(captured, entry);
      continue;
    }
    const before = replies.length;
    assert.strictEqual(handle(entry.message), true);
    assert.strictEqual(handle(entry.message), true);
    assert.lengthOf(replies, before + 1);
    assert.deepEqual(replies.at(-1), entry.reply);
    assert.lengthOf(reports, replies.length);
    assert.deepEqual(reports.at(-1), entry.message);
  }
  for (const observation of captured.observations) {
    function matches(entry: SavedRequest)
    {
      return entry.stage === observation.name;
    }
    const requests = captured.nativeRequests.filter(matches);
    assert.strictEqual(observation.requests, requests.length);
  }
  const gateway = expect(captured.gatewayAsk);
  gateway.toMatchObject({ result: 'PASS',
    beforeDecision: 0, afterDecision: 0 });
  assert.lengthOf(captured.gatewayAsk.decisions, 2);
  const approvalIds = new Set<string>();
  for (const decision of captured.gatewayAsk.decisions) {
    approvalIds.add(decision.approvalId);
  }
  assert.strictEqual(approvalIds.size, 2);
}
function checksCommittedSavedCapture()
{
  checksSavedCapture(saved);
}
it('replays real fixture declines once and keeps both saved-thread calls behind Ask',
  checksCommittedSavedCapture);

function rejectsMissingSavedRequests(stage: string)
{
  const incomplete = structuredClone(saved);
  function keepRequest(entry: (typeof saved.nativeRequests)[number])
  {
    return stage !== allRequests && entry.stage !== stage;
  }
  incomplete.nativeRequests = incomplete.nativeRequests.filter(keepRequest);
  function checkIncompleteCapture()
  {
    checksSavedCapture(incomplete);
  }
  assert.throws(checkIncompleteCapture);
}
it.each([allRequests, 'mcp', 'loaded_resume_mcp', 'reloaded_mcp', 'loaded_accept',
  'reloaded_accept', 'fixture_escalated_shell', 'fixture_file_change'])(
  'rejects a saved capture missing %s requests', rejectsMissingSavedRequests);

function rejectsChangedSavedEvidence(change: string)
{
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
    case CaptureChange.Category:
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
  function checkChangedCapture()
  {
    checksSavedCapture(changed);
  }
  assert.throws(checkChangedCapture);
}
it.each(Object.values(CaptureChange))(
  'rejects changed saved %s evidence', rejectsChangedSavedEvidence);
