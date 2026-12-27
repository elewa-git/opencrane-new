/** @file Check when a side conversation may start its first turn and how retries recover. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';

import { conversationHistoryFixture } from '@opencrane/models/testing';
import { grantStream } from '@opencrane/authz/members';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets } from '@opencrane/budgets-accounting';
import { rootTotals } from '@opencrane/models/root-budget';
import type { ChildStartRequest } from '@opencrane/models/decision-operations.types';
import { startTestDecision } from '@opencrane/models/testing/decision';
import { envelope } from '@opencrane/event-store/model-event';
import { conversations } from '@opencrane/projections/conversations';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import { history } from '@opencrane/event-store/event-history';
import { activateRequestedChild } from '@opencrane/conversations/children/activation';
import { allocateChildRoot } from '@opencrane/conversations/children/root';
import {
  addChildFirstInput, createRequestedChild, requestChild,
} from '@opencrane/conversations/children/requests';
import {
  startActivatedChild, startRecordedChild,
} from '@opencrane/computers-lifecycle/child-start';
import type { StoredEvent } from '@opencrane/event-store/contract';

import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';
import { ActorId, GrantResource, SharedEvent, Execution } from '../../examples.ts';

type StartBinding = Parameters<Parameters<typeof startActivatedChild>[6]>[0];

const rootIdentifier = z.string();
const startIdentity = z.object({ turnId: z.string() });
const setupTimeoutMs = 60_000;
const ceilingCents = 10_000;
const allowanceCents = 1000;
const workerSucceeded = 'fulfilled';
const globalLimit = 'global';
const groupLimit = 'paying_group';
const assistantResource = 'assistant';
const installation = 'test';
const computerStream = 'computer-helper';
const payingGroup = 'payer';
const helperAssistant = 'helper';
const authorisedModel = 'gpt-6.1-sol';
const participantRemoved = 'participant.removed';
const conversationClosed = 'conversation.closed';
const turnEnded = 'turn_ended';
const agentPrincipal = 'agent';
const sharedOnly = 'shared_only';
const computerLost = 'computer.lost';
const chatTask = 'chat_turn';

let context: Awaited<ReturnType<typeof summonFixture>>;
let actor: BudgetActor;
const selected = { computerId: 'child-computer', generation: 1, threadId: 'child-thread' };

/** Grant model access and prepare the Computer and payer for the child turn. */
async function initialise()
{
  context = await summonFixture();
  for (const [granteeKind, granteeId] of [['member', ActorId.Alice], [assistantResource, helperAssistant]]) {
    await context.append(grantStream(GrantResource.Model, authorisedModel), SharedEvent.GrantGiven,
      { resourceType: GrantResource.Model, resourceId: authorisedModel, granteeKind, granteeId,
        grantedBy: ActorId.Alice });
  }
  await context.append(computerStream, SharedEvent.ComputerReady,
    { assistantId: helperAssistant, computerId: selected.computerId, generation: 1 }, false);
  actor = new BudgetActor(context.nats.store, installation);
  await actor.start(ceilingCents, ceilingCents, payingGroup);
}

beforeAll(initialise, setupTimeoutMs);
afterAll(close);

/** Release the shared conversation fixture after the last case. */
async function close()
{
  await context?.close();
}

/** Save the request and first message before activating the side conversation. */
async function savedChild(allowanceBoundCents = allowanceCents)
{
  const input = { ...await context.parent(), payingGroupId: payingGroup, allowanceBoundCents };
  const intent = await requestChild(context.options, ActorId.Alice, input);
  const data = childRequestedDataSchema.parse(intent.event.data);
  const created = await createRequestedChild(context.options, ActorId.Alice, input);
  await context.auth.handler.handle(created.event, context.db);
  await addChildFirstInput(context.options, ActorId.Alice, input);
  await activateRequestedChild(context.options, ActorId.Alice, input, 1);
  return { input, data, selected: { ...selected, threadId: data.firstInputId } };
}

/** Keep the turn identifiers actually sent to the Computer. */
function recordingBridge()
{
  const sent: string[] = [];

  /** Record the send independently of the saved start. */
  function send(binding: StartBinding)
  {
    sent.push(binding.turnId);
    return Promise.resolve();
  }
  return { sent, send };
}

/** Match a Computer start to this child’s original first input. */
function startsTurn(turnId: string, row: StoredEvent)
{
  if (row.event.type !== SharedEvent.ComputerStarted)
    return false;
  const data = startIdentity.safeParse(row.event.data);
  return data.success && data.data.turnId === turnId;
}

/** Keep the same spending allowance and Computer start across retries. */
async function startsOnlyOnce()
{
  const saved = await savedChild();
  const bridge = recordingBridge();
  const first = await startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send);
  const repeated = await startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send);
  assert.equal(first.rootId, repeated.rootId);
  assert.equal(first.turnId, saved.data.firstInputId);
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([saved.data.firstInputId]);
  const computer = await history(context.nats.store, computerStream, installation);
  const matchesStart = startsTurn.bind(undefined, saved.data.firstInputId);
  const starts = computer.filter(matchesStart);
  assert.equal(starts.length, 1);
  const funds = expect(rootTotals(actor.state, rootIdentifier.parse(first.rootId)));
  funds.toEqual({
    settledCents: 0, heldCents: 0, availableCents: allowanceCents });
}
it('starts the saved first input with one root and one computer start', startsOnlyOnce);

/** Restart the budget writer after losing the acknowledgement for a saved start. */
async function lostSendReply()
{
  const saved = await savedChild();
  const bridge = recordingBridge();

  /** Deliver the turn before simulating the lost reply. */
  async function loseReply(binding: StartBinding)
  {
    await bridge.send(binding);
    throw new Error('Lost start reply');
  }
  await assert.rejects(startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, loseReply), /Lost start reply/u);
  const second = new BudgetActor(context.nats.store, installation);
  await second.start();
  actor = second;
  const recovered = await startActivatedChild(context.options, second, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send);
  assert.equal(recovered.turnId, saved.data.firstInputId);
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([saved.data.firstInputId]);
}
it('uses the same start after a lost send reply and actor restart', lostSendReply);

/** Remove access to the parent before the Computer receives the request. */
async function revokedBeforeStart()
{
  const saved = await savedChild();
  const bridge = recordingBridge();
  await context.append(`participation-${saved.input.conversationId}`, participantRemoved,
    { conversationId: saved.input.conversationId, participantId: ActorId.Alice, removedBy: ActorId.Bob });
  await assert.rejects(startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send), Error);
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([]);
}
it('does not start after parent access is removed', revokedBeforeStart);

/** Race two workers and replay the projections without sending again. */
async function twoWorkers()
{
  const saved = await savedChild();
  const bridge = recordingBridge();

  /** Use the same saved input and Computer selection for both workers. */
  function start()
  {
    return startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
      1, saved.selected, bridge.send);
  }
  const results = await Promise.allSettled([start(), start()]);

  /** Require at least one worker to confirm the start. */
  function succeeded(result: typeof results[number])
  {
    return result.status === workerSucceeded;
  }
  assert.ok(results.some(succeeded));
  await start();
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([saved.data.firstInputId]);
  const before = await context.nats.store.head();
  await context.runner.rebuild(conversations);
  await context.runner.initialise(budgets);
  await context.runner.rebuild(budgets);
  assert.equal(await context.nats.store.head(), before);
  const afterReplay = expect(bridge.sent);
  afterReplay.toEqual([saved.data.firstInputId]);
}
it('admits one start across concurrent workers and projection replay', twoWorkers);

/** Keep a caller from substituting a source, parent or payer. */
async function refusesChangedRequest()
{
  const saved = await savedChild();
  const bridge = recordingBridge();
  for (const changed of [
    { ...saved.input, sourceMessageId: 'other-source' },
    { ...saved.input, conversationId: 'other-parent' },
    { ...saved.input, payingGroupId: 'other-payer' },
  ]) {
    await assert.rejects(startActivatedChild(context.options, actor, ActorId.Alice, changed,
      1, saved.selected, bridge.send), Error);
  }
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([]);
}
it('refuses changed source, parent and payer without sending', refusesChangedRequest);

/** Refuse work in a side conversation after its parent closes. */
async function closedBeforeStart()
{
  const saved = await savedChild();
  const bridge = recordingBridge();
  await context.append(`participation-${saved.input.conversationId}`, conversationClosed,
    { conversationId: saved.input.conversationId, closedBy: ActorId.Alice }, false);
  await assert.rejects(startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send), Error);
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([]);
}
it('does not start after the parent closes', closedBeforeStart);

/** Do not send a turn whose spending allowance has already stopped. */
async function stoppedBeforeStart()
{
  const saved = await savedChild();
  const bridge = recordingBridge();
  const root = await allocateChildRoot(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected);
  const terminal = { conversationId: saved.data.childConversationId,
    turnId: saved.data.firstInputId };
  const ended = await context.append(`conversation-${saved.data.childConversationId}`,
    SharedEvent.TurnCompleted, terminal, false);
  const position = await context.nats.store.head(ended.subject);
  await actor.stopRoot(root.rootId, turnEnded, ended.subject, position);
  await assert.rejects(startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send), Error);
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([]);
}
it('does not send from a stopped root', stoppedBeforeStart);

/** Recover the original spending allowance from a saved Computer report. */
async function savedReportStart()
{
  const saved = await savedChild();
  const subject = `conversation-${saved.data.childConversationId}`;
  const report = envelope(installation, subject, SharedEvent.TurnStarted, {
    conversationId: saved.data.childConversationId, turnId: saved.data.firstInputId,
    threadId: saved.selected.threadId, assistantId: helperAssistant,
    executionMode: Execution.Restricted, sharingClass: sharedOnly,
  });
  report.source = 'computer-bridge';
  report.principal = { kind: agentPrincipal, id: helperAssistant };
  report.report = { computerId: saved.selected.computerId,
    sequence: 1, digest: 'a'.repeat(64) };
  await context.nats.seed([report]);
  const request = { conversationId: saved.data.childConversationId,
    turnId: saved.data.firstInputId, assistantId: helperAssistant, ...saved.selected };
  const admitted = await startRecordedChild(context.options, actor, request);
  assert.notEqual(admitted.rootId, undefined);
  const repeated = await startRecordedChild(context.options, actor, request);
  assert.equal(repeated.rootId, admitted.rootId);
}
it('recovers the start from a saved computer report', savedReportStart);

/** Only the signed pass can identify the computer starting a child. */
async function signedDecisionRoute()
{
  const seen: ChildStartRequest[] = [];

  /** Keep leadership stable while checking the signed Computer identity. */
  function requireLeader()
  {
    return Promise.resolve();
  }
  const admitted = {
    conversationId: 'child',
    turnId: 'input',
    threadId: 'thread',
    task: chatTask,
    requesterId: ActorId.Alice,
    payingGroupId: payingGroup,
    rootId: 'root',
    executionMode: Execution.Restricted,
    sharingClass: sharedOnly,
  } as const;
  /** Keep the admitted reply separate from the signed fields the callback receives. */
  function childStart(value: ChildStartRequest)
  {
    seen.push(value);
    return Promise.resolve(admitted);
  }
  const dispatch = { routes: [], requireLeader, childStart };
  const conversationHistory = conversationHistoryFixture(
    context.options.store, context.options.silo,
  );
  const identity = { issuer: 'https://child.test/', jwks: context.tokens.jwks,
    conversationHistory };
  const decision = await startTestDecision(actor, identity, context.options.binding,
    { dispatchOptions: dispatch });
  try {
    const pass = await context.tokens.computer({ silo: installation, computerId: selected.computerId,
      assistantId: helperAssistant, generation: 1 });
    const start = { conversationId: 'child', turnId: 'input', threadId: 'thread' };
    const body = JSON.stringify(start);
    const url = `${decision.commandUrl}/child-start`;
    const headers = { authorization: `Bearer ${pass.value}` };
    const response = await fetch(url, { method: 'POST', headers, body });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), JSON.stringify(admitted));
    const seenCheck = expect(seen);
    seenCheck.toEqual([{ conversationId: 'child', turnId: 'input', threadId: 'thread',
      assistantId: helperAssistant, computerId: selected.computerId, generation: 1 }]);
    const refused = await fetch(url, { method: 'POST', body });
    assert.equal(refused.status, 503);
    assert.equal(await refused.text(), '{"error":"unavailable"}');
    const invalid = [
      { ...start, computerId: 'other' },
      { ...start, generation: 2 },
      { ...start, conversationId: '' },
      { ...start, turnId: 'a.b' },
      { ...start, threadId: 'x'.repeat(201) },
    ];
    for (const request of invalid) {
      const extra = await fetch(url, { method: 'POST', headers, body: JSON.stringify(request) });
      assert.equal(extra.status, 503);
      assert.equal(await extra.text(), '{"error":"unavailable"}');
    }
    assert.equal(seen.length, 1);

    const longest = { ...start, threadId: '_-'.repeat(100) };
    const accepted = await fetch(url, { method: 'POST', headers, body: JSON.stringify(longest) });
    assert.equal(accepted.status, 200);
    assert.equal(seen.length, 2);
    const responseCheck = expect(seen[1]);
    responseCheck.toMatchObject(longest);
  } finally {
    await decision.close();
  }
}
it('takes the computer identity from a signed pass', signedDecisionRoute);

/** Retain the original input until the payer has capacity again. */
async function queuedForCapacity()
{
  const saved = await savedChild();
  const bridge = recordingBridge();
  await actor.configure({ scope: globalLimit, dailyCeilingCents: 0,
    ceilingCents: 0, setBy: ActorId.Alice });
  try {
    await assert.rejects(startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
      1, saved.selected, bridge.send), Error);
    const sentCheck = expect(bridge.sent);
    sentCheck.toEqual([]);
    const pending = await history(context.nats.store, computerStream, installation);
    const matchesStart = startsTurn.bind(undefined, saved.data.firstInputId);
    assert.equal(pending.some(matchesStart), false);
  } finally {
    await actor.configure({ scope: globalLimit, dailyCeilingCents: ceilingCents,
      ceilingCents, setBy: ActorId.Alice });
  }
  const admitted = await startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send);
  assert.equal(admitted.turnId, saved.data.firstInputId);
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([saved.data.firstInputId]);
}
it('keeps the original ids queued while the ceiling is zero', queuedForCapacity);

const ceilingScopes = [
  { scope: globalLimit },
  { scope: groupLimit, scopeId: payingGroup },
  { scope: assistantResource, scopeId: helperAssistant },
] as const;

/** Recheck each spending limit before a saved allocation is used. */
async function refusesCeilingLoweredAfterAllocation(scope: typeof ceilingScopes[number])
{
  const saved = await savedChild();
  const bridge = recordingBridge();
  await allocateChildRoot(context.options, actor, ActorId.Alice, saved.input, 1, saved.selected);
  await actor.configure({ ...scope, ceilingCents: 0, setBy: ActorId.Alice });
  try {
    await assert.rejects(startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
      1, saved.selected, bridge.send), Error);
    const sentCheck = expect(bridge.sent);
    sentCheck.toEqual([]);
    const computer = await history(context.nats.store, computerStream, installation);
    const matchesStart = startsTurn.bind(undefined, saved.data.firstInputId);
    assert.equal(computer.some(matchesStart), false);
  } finally {
    await actor.configure({ ...scope, ceilingCents, setBy: ActorId.Alice });
  }
}
it.each(ceilingScopes)('refuses a saved root after the $scope ceiling falls to zero',
  refusesCeilingLoweredAfterAllocation);

/** Allow work under the smallest positive allowance. */
async function startsWithOneCent()
{
  const saved = await savedChild(1);
  const bridge = recordingBridge();
  await startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send);
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([saved.data.firstInputId]);
}
it('starts a child with a one-cent allowance', startsWithOneCent);

/** Refuse to send to a Computer generation that has been lost. */
async function lostGeneration()
{
  const saved = await savedChild();
  const bridge = recordingBridge();
  await context.append(computerStream, computerLost,
    { assistantId: helperAssistant, computerId: selected.computerId }, false);
  await assert.rejects(startActivatedChild(context.options, actor, ActorId.Alice, saved.input,
    1, saved.selected, bridge.send), Error);
  const sentCheck = expect(bridge.sent);
  sentCheck.toEqual([]);
}
it('does not send after the computer generation is lost', lostGeneration);
