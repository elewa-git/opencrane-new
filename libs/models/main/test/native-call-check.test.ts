import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { tokenVerifier } from '@opencrane/auth/tokens';
import { history } from '@opencrane/event-store/event-history';
import { createEventStore, type EventStore } from '@opencrane/event-store/jetstream';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { savedEventFields } from '@opencrane/events-envelope/testing';

import { parseTurnToken } from '../src/admission/decision-turn-token.ts';
import { admitDescendant, descendantId } from '../src/admission/descendant-admission.ts';
import { checkNativeCall } from '../src/native-call-check.ts';
import { fixture } from './fixture.ts';
import { saveNativeAllowance } from './native-allowance.ts';

/** Keep the route and wire values independent of the implementation under test. */
const authorisationPath = '/authorize';
const accessWindowMs = 2_000;
const afterDeadlineMs = 2_050;

const accessExamples = {
  NoMemory: 'memory_free',
  Denied: 'deny',
  System: 'system',
  Completed: 'completed',
} as const;

const claimExamples = {
  Requester: 'requester',
  Delegation: 'delegation',
  Task: 'task',
} as const;

const readExamples = {
  Unavailable: 'unavailable',
  Missing: 'missing',
  Late: 'late',
  Legacy: 'legacy',
  Mismatched: 'mismatched',
  Wrong: 'wrong',
} as const;

const activityExamples = {
  StopRequested: 'agent.turn_stop_requested',
  TurnCompleted: 'agent.turn_completed',
  ConversationClosed: 'conversation.closed',
  ParentClosed: 'parent closed',
  ChildClosed: 'child closed',
  RootClosed: 'root closed',
  TurnClosed: 'computer.turn_closed',
  DelegationCompleted: 'delegation.completed',
  ComputerReady: 'computer.ready',
} as const;

type Context = Awaited<ReturnType<typeof fixture>>;
const disabled = 'Native delegation is disabled';
const refused = 'Request refused or decision service unavailable';
const responseSchema = z.object({ error: z.string(), requestId: z.string() });
const scopes = { models: ['gpt-6.1-sol'], tools: [], resources: [], operations: [],
  destinations: [], connectionIds: [], profileIds: [] };
const root = { assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
  turnId: 'bound-root', threadId: 'bound-thread', requesterId: 'alice', task: 'chat_turn',
  payingGroupId: 'personal-default', executionMode: accessExamples.NoMemory, model: 'gpt-6.1-sol',
  providerId: 'provider', bindingSequence: 1 };
type Parent = { delegationId: string; turnId: string; threadId: string };
type NativeClaims = ReturnType<typeof claims>;
type ComputerChange = { computer?: string; generation?: number };

function child(name: string, parent?: Parent)
{
  const binding = { ...root, task: 'native_descendant', delegationId: '', rootId: 'root',
    rootTurnId: root.turnId, rootThreadId: root.threadId, generation: 1,
    parentTurnId: parent?.turnId ?? root.turnId, parentThreadId: parent?.threadId ?? root.threadId,
    turnId: `turn-${name}`, threadId: `thread-${name}`, spawnItemId: `spawn-${name}`,
    dataClass: 'private', scopes,
    ...(parent ? { parentDelegationId: parent.delegationId } : {}) };
  binding.delegationId = descendantId('test', binding);
  return binding;
}
async function admit(context: Context, binding: ReturnType<typeof child>)
{
  const claims = { jti: binding.delegationId, typ: 'descendant-admission', silo: 'test', binding };
  const signed = await context.sign(claims, 'delegation-admission');
  const verifier = tokenVerifier(context.identity.jwks, context.identity.issuer);
  return admitDescendant(context.nats.store, context.binding, verifier, signed);
}
async function setup()
{
  const context = await fixture(2000, 20000, false, root.model);
  await context.append('computer-assistant', 'computer.turn_started', root);
  await saveNativeAllowance(context, root);
  return context;
}
function claims(context: Context, binding: ReturnType<typeof child>)
{
  const delegation = ['alice'];
  if (binding.parentDelegationId)
    delegation.push(binding.parentDelegationId);
  delegation.push(binding.delegationId);
  return { ...context.t, task: binding.task, turn: binding.turnId, thread: binding.threadId,
    providerId: binding.providerId, bindingSequence: binding.bindingSequence, delegation };
}
async function request(context: Context, fields: NativeClaims, path: string = authorisationPath)
{
  const signed = await context.sign(fields, 'decision-service');
  const headers = { ...context.headers, 'x-turn-token': signed,
    'session-id': String(fields['thread']) };
  // Send invalid JSON so reaching the final refusal proves the body was never parsed.
  const options = { method: 'POST', headers, body: 'not json' };
  const response = await fetch(`${context.options.decisionUrl}${path}`, options);
  const refusedStatus = expect(response.status);
  refusedStatus.toBe(403);
  const result = responseSchema.parse(await response.json());
  const rows = await history(context.nats.store, `decision-${result.requestId}`, 'test');
  const decisionCount = expect(rows);
  decisionCount.toHaveLength(1);
  const recordedDecision = expect(rows[0]?.event.data);
  recordedDecision.toMatchObject({ outcome: accessExamples.Denied });
  return result.error;
}
async function noSpending(context: Context, position: number)
{
  const budgetPosition = expect(await context.nats.store.head('budget-test'));
  budgetPosition.toBe(position);
  const reservationCount = expect(context.actor.state.reservations);
  reservationCount.toHaveLength(0);
  const dispatchCount = expect(context.actor.state.dispatches);
  dispatchCount.toHaveLength(0);
  const providerCalls = expect(context.received());
  providerCalls.toBe(0);
}

let context: Context;
const first = child('first');
const second = child('second', first);
beforeAll(async function prepare()
{
  context = await setup();
  await admit(context, first);
  await admit(context, second);
}, 120_000);
afterAll(async function close()
{
  await context.close();
});

async function reachesFinalRefusal(depth: number)
{
  const binding = depth === 2 ? first : second;
  const fields = claims(context, binding);
  const position = await context.nats.store.head('budget-test');
  const check = vi.spyOn(context.actor, 'checkBudget');
  const reserve = vi.spyOn(context.actor, 'beginCall');
  const dispatch = vi.spyOn(context.actor, 'admitDispatch');
  try {
    for (const path of [authorisationPath, '/authorize/mcp/fixture/installed',
      '/authorize/mcp/memory/server']) {
      const publicRefusal = expect(await request(context, fields, path));
      publicRefusal.toBe(disabled);
    }
    const signed = await context.sign(fields, 'decision-service');
    const headers = { 'x-turn-token': signed, 'session-id': binding.threadId };
    for (const path of ['/v1/responses', '/mcp/fixture/installed']) {
      const reply = await context.call(headers, {}, path);
      const replyCode = expect(reply.status);
      replyCode.toBe(403);
      const replyBody = expect(reply.text);
      replyBody.toContain(disabled);
    }
    const budgetCheck = expect(check).not;
    budgetCheck.toHaveBeenCalled();
    const reserveCalls = expect(reserve).not;
    reserveCalls.toHaveBeenCalled();
    const dispatchCalls = expect(dispatch).not;
    dispatchCalls.toHaveBeenCalled();
    await noSpending(context, position);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each([2, 3])('checks a saved chain of length %s before the final disabled refusal',
  reachesFinalRefusal);

const changedClaims = [
  ['turn', 'other'], ['thread', 'other'], ['conversation', 'other'], [claimExamples.Requester, 'bob'],
  ['assistant', 'other'], ['model', 'gpt-6-astra'], ['providerId', 'other'],
  ['bindingSequence', 2], ['sharingClass', 'shared_only'],
  [claimExamples.Delegation, ['alice']], [claimExamples.Delegation, ['bob', first.delegationId]],
  [claimExamples.Delegation, ['alice', 'extra', first.delegationId]],
  [claimExamples.Delegation, ['alice', first.delegationId, second.delegationId, 'extra']],
  [claimExamples.Task, 'chat_turn'],
] as const;
async function refusesClaim(field: string, value: typeof changedClaims[number][1])
{
  const fields = { ...claims(context, first), [field]: value };
  // Keep the chain valid so this case reaches the saved requester comparison.
  if (field === claimExamples.Requester)
    fields.delegation = [String(value), first.delegationId];
  const invalidClaim = expect(await request(context, fields));
  invalidClaim.toBe(refused);
  if (field === claimExamples.Delegation || field === claimExamples.Task) {
    const changedCheck = expect(directCheck(fields)).rejects.not;
    await changedCheck.toThrow(disabled);
    return;
  }
  const changedAccess = expect(directCheck(fields)).rejects;
  await changedAccess.toThrow('Descendant claim refused');
}
it.each(changedClaims)('refuses a changed %s claim (%j)', refusesClaim);

async function refusesRead(change: string)
{
  const original = context.nats.store.readStream.bind(context.nats.store);
  const subject = `delegation-${second.delegationId}`;
  async function* readStream(...args: Parameters<EventStore['readStream']>)
  {
    if (args[0] !== subject) {
      yield* original(...args);
      return;
    }
    const deadline = expect(args[2]);
    deadline.toBeLessThanOrEqual(performance.now() + accessWindowMs);
    if (change === readExamples.Unavailable)
      throw new Error('private values');
    if (change === readExamples.Missing)
      return;
    if (change === readExamples.Late)
      await delay(afterDeadlineMs);
    for await (const row of original(...args)) {
      const data = savedEventFields.parse(row.event.data);
      let changed: EventPayload = { ...data, requesterId: 'bob' };
      if (change === readExamples.Legacy) {
        changed = { delegationId: second.delegationId, parentComputerId: 'computer',
          childComputerId: 'other', rootBudgetId: 'root' };
      }
      if (change === readExamples.Late)
        changed = data;
      yield { ...row, event: { ...row.event, data: changed } };
    }
  }
  context.nats.store.readStream = readStream;
  try {
    const publicRefusal = expect(await request(context, claims(context, second)));
    publicRefusal.toBe(refused);
  } finally {
    context.nats.store.readStream = original;
  }
  const restoredRequest = expect(await request(context, claims(context, second)));
  restoredRequest.toBe(disabled);
}
it.each([
  readExamples.Missing, readExamples.Legacy, readExamples.Mismatched,
  readExamples.Unavailable, readExamples.Late,
])(
  'refuses a %s delegation read within the decision deadline', refusesRead);

async function refusesActivity(change: string)
{
  const isolated = await setup();
  try {
    await admit(isolated, first);
    await admit(isolated, second);
    const position = await isolated.nats.store.head('budget-test');
    const initialRefusal = expect(await request(isolated, claims(isolated, second)));
    initialRefusal.toBe(disabled);
    let subject = 'conversation-conversation';
    let type = change;
    let data: Record<string, EventPayload[string]> = { conversationId: 'conversation',
      turnId: root.turnId };
    if (change === activityExamples.StopRequested)
      data['requestedBy'] = 'alice';
    if (change === activityExamples.ConversationClosed) {
      data = { conversationId: 'conversation', closedBy: 'alice' };
    }
    if (change === activityExamples.ParentClosed || change === activityExamples.ChildClosed ||
        change === activityExamples.RootClosed) {
      subject = 'computer-assistant';
      type = activityExamples.TurnClosed;
      let binding: typeof root | ReturnType<typeof child> = first;
      if (change === activityExamples.ChildClosed)
        binding = second;
      if (change === activityExamples.RootClosed)
        binding = root;
      data = { ...binding, status: accessExamples.Completed };
    }
    if (change === activityExamples.DelegationCompleted) {
      subject = `delegation-${second.delegationId}`;
      data = { version: 1, delegationId: second.delegationId, outcome: accessExamples.Completed,
        terminalEvidence: { eventId: 'terminal', position: 1 } };
    }
    if (change === activityExamples.ComputerReady) {
      subject = 'computer-assistant';
      data = { assistantId: 'assistant', computerId: 'computer', generation: 2, podUid: 'new' };
    }
    const event = { id: 'changed', commandId: 'changed', subject, type, data, silo: 'test',
      source: 'opencrane-server', principal: { kind: accessExamples.System, id: 'opencrane-server' },
      time: new Date().toISOString(), correlation: {} };
    await isolated.nats.seed([event]);
    const staleChain = expect(await request(isolated, claims(isolated, second)));
    staleChain.toBe(refused);
    await noSpending(isolated, position);
  } finally {
    await isolated.close();
  }
}
it.each([
  activityExamples.StopRequested, activityExamples.TurnCompleted, activityExamples.ConversationClosed,
  activityExamples.ParentClosed, activityExamples.ChildClosed, activityExamples.RootClosed,
  activityExamples.ComputerReady, activityExamples.DelegationCompleted,
])(
  'refuses recorded root activity: %s', refusesActivity);

async function acceptsUnrelatedActivity()
{
  await context.append('conversation-conversation', activityExamples.TurnCompleted, {
    conversationId: 'conversation', turnId: 'unrelated' });
  const unrelatedTurn = expect(await request(context, claims(context, second)));
  unrelatedTurn.toBe(disabled);
}
it('ignores completion of an unrelated turn', acceptsUnrelatedActivity);

async function directCheck(fields: NativeClaims, patch: ComputerChange = {},
  store = context.nats.store)
{
  const turn = parseTurnToken({ iat: 1, exp: 121, ...fields });
  const computer = { assistant: 'assistant', computer: 'computer', generation: 1, ...patch };
  const checked = await context.credentials.check(context.headers);
  const started = performance.now();
  const nativeTurn = {
    computer, turn, computerSequence: checked.sequence, started, deadline: started + accessWindowMs,
  };
  return checkNativeCall(store, context.binding, nativeTurn);
}
async function refusesComputer(field: string, value: string | number)
{
  const patch = { [field]: value };
  const foreignComputer = expect(directCheck(claims(context, first), patch)).rejects;
  await foreignComputer.toThrow(
    'Descendant claim refused');
  const unmodifiedComputer = expect(directCheck(claims(context, first))).rejects;
  await unmodifiedComputer.toThrow(disabled);
}
it.each([['computer', 'other'], ['generation', 2]])(
  'compares the authenticated computer %s with the saved child', refusesComputer);

async function refusesEmptyModelScope()
{
  const narrow = { ...child('narrow'), scopes: { ...scopes, models: [] } };
  await admit(context, narrow);
  const missingScope = expect(await request(context, claims(context, narrow)));
  missingScope.toBe(refused);
  const unverifiedScope = expect(directCheck(claims(context, narrow))).rejects;
  await unverifiedScope.toThrow(
    'Descendant model scope refused');
}
it('requires the selected model in the recorded model scope', refusesEmptyModelScope);

async function refusesRecordedParent(change: string)
{
  const store = await createEventStore(await context.nats.client('command'));
  const original = store.readStream.bind(store);
  async function* readStream(...args: Parameters<EventStore['readStream']>)
  {
    for await (const row of original(...args)) {
      if (row.event.id !== first.delegationId) {
        yield row;
        continue;
      }
      if (change === readExamples.Missing)
        continue;
      const data = savedEventFields.parse(row.event.data);
      const changed = { ...data, threadId: 'wrong-parent-thread' };
      yield { ...row, event: { ...row.event, data: changed } };
    }
  }
  store.readStream = readStream;
  const missingParent = expect(directCheck(claims(context, second), {}, store)).rejects;
  await missingParent.toThrow('Parent refused');
  const savedParent = expect(directCheck(claims(context, second))).rejects;
  await savedParent.toThrow(disabled);
}
it.each([readExamples.Missing, readExamples.Wrong])(
  'refuses a %s recorded parent', refusesRecordedParent);

async function refusesUnavailableComputerRead()
{
  const store = await createEventStore(await context.nats.client('command'));
  function readStream(): ReturnType<EventStore['readStream']>
  {
    throw new Error('private binding values');
  }
  store.readStream = readStream;
  const unavailableHistory = expect(directCheck(claims(context, second), {}, store)).rejects;
  await unavailableHistory.toThrow(
    /^Delegation agreement unavailable$/u);
}
it('refuses an unavailable computer read without exposing stored values',
  refusesUnavailableComputerRead);

async function refusesMissingComputerRecord()
{
  const fields = { ...claims(context, first), delegation: ['alice', readExamples.Missing] };
  const publicRefusal = expect(await request(context, fields));
  publicRefusal.toBe(refused);
  const missingComputer = expect(directCheck(fields)).rejects;
  await missingComputer.toThrow('Descendant admission missing or closed');
}
it('requires a saved computer admission for the last delegation id', refusesMissingComputerRecord);
