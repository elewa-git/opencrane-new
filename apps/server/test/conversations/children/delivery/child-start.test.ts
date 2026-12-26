import { conversationHistoryFixture } from '@opencrane/models/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { grantStream } from '@opencrane/authz/members';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets } from '@opencrane/models/accounting';
import { rootTotals } from '@opencrane/models/root-budget';
import type { ChildStartRequest } from '@opencrane/models/decision-operations.types';
import { startTestDecision } from '@opencrane/models/testing/decision';
import { envelope } from '@opencrane/event-store/model-event';
import { conversations } from '@opencrane/projections/conversations';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import { history } from '@opencrane/event-store/event-history';
import { activateRequestedChild } from '@opencrane/conversations/children/activation';
import { allocateChildRoot } from '@opencrane/conversations/children/root';
import { addChildFirstInput, createRequestedChild, requestChild }
  from '@opencrane/conversations/children/requests';
import { startActivatedChild, startRecordedChild } from '@opencrane/computers-lifecycle/child-start';
import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';

let context: Awaited<ReturnType<typeof summonFixture>>;
let actor: BudgetActor;
const selected = { computerId: 'child-computer', generation: 1, threadId: 'child-thread' };

async function initialise() {
  context = await summonFixture();
  for (const [granteeKind, granteeId] of [['member', 'alice'], ['assistant', 'helper']]) {
    await context.append(grantStream('model', 'gpt-6.1-sol'), 'grant.given',
      { resourceType: 'model', resourceId: 'gpt-6.1-sol', granteeKind, granteeId,
        grantedBy: 'alice' });
  }
  await context.append('computer-helper', 'computer.ready',
    { assistantId: 'helper', computerId: selected.computerId, generation: 1 }, false);
  actor = new BudgetActor(context.nats.store, 'test');
  await actor.start(10_000, 10_000, 'payer');
}

beforeAll(initialise, 60_000);
afterAll(async () => context?.close());

async function savedChild(allowanceBoundCents = 1000) {
  const input = { ...await context.parent(), payingGroupId: 'payer', allowanceBoundCents };
  const intent = await requestChild(context.options, 'alice', input);
  const data = childRequestedDataSchema.parse(intent.event.data);
  const created = await createRequestedChild(context.options, 'alice', input);
  await context.auth.handler.handle(created.event, context.db);
  await addChildFirstInput(context.options, 'alice', input);
  await activateRequestedChild(context.options, 'alice', input, 1);
  return { input, data, selected: { ...selected, threadId: data.firstInputId } };
}

function recordingBridge() {
  const sent: string[] = [];
  function send(binding: { turnId: string }) {
    sent.push(binding.turnId);
    return Promise.resolve();
  }
  return { sent, send };
}

async function startsOnlyOnce() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  const first = await startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, bridge.send);
  const repeated = await startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, bridge.send);
  expect(first.rootId).toBe(repeated.rootId);
  expect(first.turnId).toBe(saved.data.firstInputId);
  expect(bridge.sent).toEqual([saved.data.firstInputId]);
  const computer = await history(context.nats.store, 'computer-helper', 'test');
  function startedThisTurn(row: typeof computer[number]) {
    if (row.event.type !== 'computer.turn_started') return false;
    const data = z.object({ turnId: z.string() }).safeParse(row.event.data);
    return data.success && data.data.turnId === saved.data.firstInputId;
  }
  const starts = computer.filter(startedThisTurn);
  expect(starts).toHaveLength(1);
  expect(rootTotals(actor.state, z.string().parse(first.rootId))).toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
}
it('starts the saved first input with one root and one computer start', startsOnlyOnce);

async function lostSendReply() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  async function loseReply(binding: { turnId: string }) {
    await bridge.send(binding);
    throw new Error('Lost start reply');
  }
  await expect(startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, loseReply)).rejects.toThrow('Lost start reply');
  const second = new BudgetActor(context.nats.store, 'test');
  await second.start();
  actor = second;
  const recovered = await startActivatedChild(context.options, second, 'alice', saved.input,
    1, saved.selected, bridge.send);
  expect(recovered.turnId).toBe(saved.data.firstInputId);
  expect(bridge.sent).toEqual([saved.data.firstInputId]);
}
it('uses the same start after a lost send reply and actor restart', lostSendReply);

async function revokedBeforeStart() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  await context.append(`participation-${saved.input.conversationId}`, 'participant.removed',
    { conversationId: saved.input.conversationId, participantId: 'alice', removedBy: 'bob' });
  await expect(startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, bridge.send)).rejects.toThrow();
  expect(bridge.sent).toEqual([]);
}
it('does not start after parent access is removed', revokedBeforeStart);

async function twoWorkers() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  function start() {
    return startActivatedChild(context.options, actor, 'alice', saved.input,
      1, saved.selected, bridge.send);
  }
  const results = await Promise.allSettled([start(), start()]);
  expect(results.some(result => result.status === 'fulfilled')).toBe(true);
  await start();
  expect(bridge.sent).toEqual([saved.data.firstInputId]);
  const before = await context.nats.store.head();
  await context.runner.rebuild(conversations);
  await context.runner.initialise(budgets);
  await context.runner.rebuild(budgets);
  expect(await context.nats.store.head()).toBe(before);
  expect(bridge.sent).toEqual([saved.data.firstInputId]);
}
it('admits one start across concurrent workers and projection replay', twoWorkers);

async function refusesChangedRequest() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  for (const changed of [
    { ...saved.input, sourceMessageId: 'other-source' },
    { ...saved.input, conversationId: 'other-parent' },
    { ...saved.input, payingGroupId: 'other-payer' },
  ]) {
    await expect(startActivatedChild(context.options, actor, 'alice', changed,
      1, saved.selected, bridge.send)).rejects.toThrow();
  }
  expect(bridge.sent).toEqual([]);
}
it('refuses changed source, parent and payer without sending', refusesChangedRequest);

async function closedBeforeStart() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  await context.append(`participation-${saved.input.conversationId}`, 'conversation.closed',
    { conversationId: saved.input.conversationId, closedBy: 'alice' }, false);
  await expect(startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, bridge.send)).rejects.toThrow();
  expect(bridge.sent).toEqual([]);
}
it('does not start after the parent closes', closedBeforeStart);

async function stoppedBeforeStart() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  const root = await allocateChildRoot(context.options, actor, 'alice', saved.input,
    1, saved.selected);
  const terminal = { conversationId: saved.data.childConversationId,
    turnId: saved.data.firstInputId };
  const ended = await context.append(`conversation-${saved.data.childConversationId}`,
    'agent.turn_completed', terminal, false);
  const position = await context.nats.store.head(ended.subject);
  await actor.stopRoot(root.rootId, 'turn_ended', ended.subject, position);
  await expect(startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, bridge.send)).rejects.toThrow();
  expect(bridge.sent).toEqual([]);
}
it('does not send from a stopped root', stoppedBeforeStart);

async function savedReportStart() {
  const saved = await savedChild();
  const subject = `conversation-${saved.data.childConversationId}`;
  const report = envelope('test', subject, 'agent.turn_started', {
    conversationId: saved.data.childConversationId, turnId: saved.data.firstInputId,
    threadId: saved.selected.threadId, assistantId: 'helper',
    executionMode: 'restricted', sharingClass: 'shared_only',
  });
  report.source = 'computer-bridge';
  report.principal = { kind: 'agent', id: 'helper' };
  report.report = { computerId: saved.selected.computerId,
    sequence: 1, digest: 'a'.repeat(64) };
  await context.nats.seed([report]);
  const request = { conversationId: saved.data.childConversationId,
    turnId: saved.data.firstInputId, assistantId: 'helper', ...saved.selected };
  const admitted = await startRecordedChild(context.options, actor, request);
  expect(admitted.rootId).toBeDefined();
  const repeated = await startRecordedChild(context.options, actor, request);
  expect(repeated.rootId).toBe(admitted.rootId);
}
it('recovers the start from a saved computer report', savedReportStart);

/** Only the signed pass can identify the computer starting a child. */
async function signedDecisionRoute()
{
  const seen: ChildStartRequest[] = [];
  function requireLeader() { return Promise.resolve(); }
  const admitted = {
    conversationId: 'child',
    turnId: 'input',
    threadId: 'thread',
    task: 'chat_turn',
    requesterId: 'alice',
    payingGroupId: 'payer',
    rootId: 'root',
    executionMode: 'restricted',
    sharingClass: 'shared_only',
  } as const;
  /** Keep the admitted reply separate from the signed fields the callback receives. */
  function childStart(value: ChildStartRequest)
  {
    seen.push(value);
    return Promise.resolve(admitted);
  }
  const dispatch = { routes: [], requireLeader, childStart };
  const conversationHistory = conversationHistoryFixture(
      context.options.store, context.options.silo);
    const identity = { issuer: 'https://child.test/', jwks: context.tokens.jwks,
      conversationHistory };
  const decision = await startTestDecision(actor, identity, context.options.binding,
    { dispatchOptions: dispatch });
  try {
    const pass = await context.tokens.computer({ silo: 'test', computerId: selected.computerId,
      assistantId: 'helper', generation: 1 });
    const start = { conversationId: 'child', turnId: 'input', threadId: 'thread' };
    const body = JSON.stringify(start);
    const url = `${decision.commandUrl}/child-start`;
    const headers = { authorization: `Bearer ${pass.value}` };
    const response = await fetch(url, { method: 'POST', headers, body });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(JSON.stringify(admitted));
    expect(seen).toEqual([{ conversationId: 'child', turnId: 'input', threadId: 'thread',
      assistantId: 'helper', computerId: selected.computerId, generation: 1 }]);
    const refused = await fetch(url, { method: 'POST', body });
    expect(refused.status).toBe(503);
    expect(await refused.text()).toBe('{"error":"unavailable"}');
    const invalid = [
      { ...start, computerId: 'other' },
      { ...start, generation: 2 },
      { ...start, conversationId: '' },
      { ...start, turnId: 'a.b' },
      { ...start, threadId: 'x'.repeat(201) },
    ];
    for (const request of invalid)
    {
      const extra = await fetch(url, { method: 'POST', headers, body: JSON.stringify(request) });
      expect(extra.status).toBe(503);
      expect(await extra.text()).toBe('{"error":"unavailable"}');
    }
    expect(seen).toHaveLength(1);

    const longest = { ...start, threadId: '_-'.repeat(100) };
    const accepted = await fetch(url, { method: 'POST', headers, body: JSON.stringify(longest) });
    expect(accepted.status).toBe(200);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toMatchObject(longest);
  } finally {
    await decision.close();
  }
}
it('takes the computer identity from a signed pass', signedDecisionRoute);

async function queuedForCapacity() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  await actor.configure({ scope: 'global', dailyCeilingCents: 0,
    ceilingCents: 0, setBy: 'alice' });
  try {
    await expect(startActivatedChild(context.options, actor, 'alice', saved.input,
      1, saved.selected, bridge.send)).rejects.toThrow();
    expect(bridge.sent).toEqual([]);
    const pending = await history(context.nats.store, 'computer-helper', 'test');
    function startedThisTurn(row: typeof pending[number]) {
      if (row.event.type !== 'computer.turn_started') return false;
      const data = z.object({ turnId: z.string() }).safeParse(row.event.data);
      return data.success && data.data.turnId === saved.data.firstInputId;
    }
    expect(pending.some(startedThisTurn)).toBe(false);
  } finally {
    await actor.configure({ scope: 'global', dailyCeilingCents: 10_000,
      ceilingCents: 10_000, setBy: 'alice' });
  }
  const admitted = await startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, bridge.send);
  expect(admitted.turnId).toBe(saved.data.firstInputId);
  expect(bridge.sent).toEqual([saved.data.firstInputId]);
}
it('keeps the original ids queued while the ceiling is zero', queuedForCapacity);

const ceilingScopes = [
  { scope: 'global' },
  { scope: 'paying_group', scopeId: 'payer' },
  { scope: 'assistant', scopeId: 'helper' },
] as const;

async function refusesCeilingLoweredAfterAllocation(scope: typeof ceilingScopes[number]) {
  const saved = await savedChild();
  const bridge = recordingBridge();
  await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, saved.selected);
  await actor.configure({ ...scope, ceilingCents: 0, setBy: 'alice' });
  try {
    await expect(startActivatedChild(context.options, actor, 'alice', saved.input,
      1, saved.selected, bridge.send)).rejects.toThrow();
    expect(bridge.sent).toEqual([]);
    const computer = await history(context.nats.store, 'computer-helper', 'test');
    function startsThisChild(row: typeof computer[number]) {
      if (row.event.type !== 'computer.turn_started') return false;
      const data = z.object({ turnId: z.string() }).safeParse(row.event.data);
      return data.success && data.data.turnId === saved.data.firstInputId;
    }
    expect(computer.some(startsThisChild)).toBe(false);
  } finally {
    await actor.configure({ ...scope, ceilingCents: 10_000, setBy: 'alice' });
  }
}
it.each(ceilingScopes)('refuses a saved root after the $scope ceiling falls to zero',
  refusesCeilingLoweredAfterAllocation);

async function startsWithOneCent() {
  const saved = await savedChild(1);
  const bridge = recordingBridge();
  await startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, bridge.send);
  expect(bridge.sent).toEqual([saved.data.firstInputId]);
}
it('starts a child with a one-cent allowance', startsWithOneCent);

async function lostGeneration() {
  const saved = await savedChild();
  const bridge = recordingBridge();
  await context.append('computer-helper', 'computer.lost',
    { assistantId: 'helper', computerId: selected.computerId }, false);
  await expect(startActivatedChild(context.options, actor, 'alice', saved.input,
    1, saved.selected, bridge.send)).rejects.toThrow();
  expect(bridge.sent).toEqual([]);
}
it('does not send after the computer generation is lost', lostGeneration);
