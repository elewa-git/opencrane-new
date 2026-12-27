import { once } from 'node:events';
import { request, IncomingMessage, type ClientRequest } from 'node:http';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { tokenVerifier } from '@opencrane/auth/tokens';
import { grantStream } from '@opencrane/authz/members';
import { history } from '@opencrane/event-store/event-history';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { priceTableId } from '@opencrane/models-pricing';

import { parseTurnToken } from '../src/admission/decision-turn-token.ts';
import { admitDescendant, descendantId } from '../src/admission/descendant-admission.ts';
import { BudgetActor } from '../src/budgets/actor.ts';
import { rootTotals } from '../src/budgets/root-budget.ts';
import { grantModelCall } from '../src/call-retry.ts';
import { reserveNativeCall } from '../src/native-call-check.ts';
import type { NativeReservation } from '../src/native-call.types.ts';
import { fixture } from './fixture.ts';
import { startTestDecision } from './support/test-decision.ts';

/** Keep the saved events and refusals independent of the implementation under test. */
const budgetSubject = 'budget-test';
const missingRoot = 'missing';
const foreignTurn = 'foreign';
const elapsedAccessMs = 2_001;

const budgetExamples = {
  Settled: 'budget.settled',
  DispatchAdmitted: 'budget.call_dispatch_admitted',
  Reserved: 'budget.reserved',
  DecisionRecorded: 'decision.recorded',
  RootStopped: 'budget.root_stopped',
} as const;

const resultExamples = {
  Denied: 'deny',
  Receipt: 'provider_receipt',
  Settled: 'settled',
  Completed: 'completed',
  NotDispatched: 'not_dispatched',
  Exhausted: 'allowance_exhausted',
  Unavailable: 'unavailable',
  Allowed: 'allow',
  ModelAllowed: 'model_allowed',
  Appended: 'appended',
  Fulfilled: 'fulfilled',
} as const;

const accessExamples = {
  NoMemory: 'memory_free',
  Model: 'model',
  Member: 'member',
  Human: 'human',
} as const;

const changeExamples = {
  Missing: 'missing',
  Foreign: 'foreign',
  Generation: 'generation',
  CallerBudget: 'caller budget',
  Payer: 'payer',
  Ended: 'ended',
  Stale: 'stale',
  Overrun: 'overrun',
  Revocation: 'revocation',
  Exhaustion: 'exhaustion',
  Stop: 'stop',
  LostReply: 'lost reply',
  UnknownRead: 'unknown read',
  Body: 'body',
  Deadline: 'deadline',
  LostAdmission: 'lost admission',
} as const;

const publicRefusalSchema = z.object({ error: z.string(), requestId: z.string() });
const commandTypeSchema = z.object({ type: z.string() });
const recordedDecisionSchema = z.object({ type: z.string(), id: z.string() });

type Context = Awaited<ReturnType<typeof setup>>;
const start = { assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
  turnId: 'native-root', threadId: 'native-thread', requesterId: 'alice', task: 'chat_turn',
  payingGroupId: 'personal-default', executionMode: accessExamples.NoMemory, model: 'gpt-5.5-pro',
  providerId: 'provider', bindingSequence: 1 };
const allowance = { requesterId: 'alice', conversationId: 'conversation', turnId: start.turnId,
  threadId: start.threadId, assistantId: 'assistant', computerId: 'computer', generation: 1,
  payingGroupId: 'personal-default', allowanceCents: 1000 };
const rootCall = { requesterId: 'alice', conversationId: 'conversation', turnId: start.turnId,
  threadId: start.threadId, assistantId: 'assistant', computerId: 'computer', generation: 1,
  payingGroupId: 'personal-default', model: start.model, priceTableId,
  contextDigest: '0'.repeat(64) };
const body = { model: start.model, stream: true, input: 'hello', max_output_tokens: 16 };
const requestBody = JSON.stringify(body);
const verifiedCallId = 'verified-call';
async function setup(rootPatch: Partial<typeof allowance> = {})
{
  const context = await fixture(10_000, 20_000, false, start.model);
  await context.append('computer-assistant', 'computer.turn_started', start);
  const rootBinding = { ...allowance, ...rootPatch };
  const root = await context.actor.setRootAllowance(rootBinding);
  const store = await createEventStore(await context.nats.client('command'));
  const replica = await startTestDecision(context.actor, context.identity, context.binding);
  return Object.assign(context, { root, store, replica });
}
async function close(context: Context)
{
  await context.replica.close();
  await context.close();
}
function child(context: Context, name: string)
{
  const scopes = { models: [start.model], tools: [], resources: [], operations: [],
    destinations: [], connectionIds: [], profileIds: [] };
  const binding = { ...start, task: 'native_descendant', generation: 1, dataClass: 'private',
    rootId: context.root.rootId, rootTurnId: start.turnId, rootThreadId: start.threadId,
    parentTurnId: start.turnId, parentThreadId: start.threadId, delegationId: '', scopes,
    turnId: `turn-${name}`, threadId: `thread-${name}`, spawnItemId: `spawn-${name}` };
  binding.delegationId = descendantId('test', binding);
  return binding;
}
async function admit(context: Context, binding: ReturnType<typeof child>, ttl = 120)
{
  binding.delegationId = descendantId('test', binding);
  const claims = { typ: 'descendant-admission', silo: 'test', jti: binding.delegationId, binding };
  const decision = await context.sign(claims, 'delegation-admission', ttl);
  const verifier = tokenVerifier(context.identity.jwks, context.identity.issuer);
  return admitDescendant(context.store, context.binding, verifier, decision);
}
function claims(context: Context, binding: ReturnType<typeof child>)
{
  return { ...context.t, task: binding.task, turn: binding.turnId, thread: binding.threadId,
    providerId: binding.providerId, bindingSequence: binding.bindingSequence,
    delegation: ['alice', binding.delegationId], iat: 1, exp: 121 };
}
async function startCall(context: Context, binding: ReturnType<typeof child>, raw: string,
  store = context.nats.store, actor = context.actor)
{
  let held: string | undefined;
  function pauseBeforeDecision(reservationId: string): Promise<string>
  {
    held = reservationId;
    throw new Error('Decision not yet saved');
  }
  try {
    const holdRequest = {
      raw, callId: `call-${binding.turnId}-${raw}`, allow: pauseBeforeDecision,
    };
    await nativeGrant(context, binding, holdRequest, store, actor);
    throw new Error('Dispatch must wait for a decision');
  } catch (error) {
    if (held === undefined)
      throw error;
    const retryError = expect(error);
    retryError.toMatchObject({ message: 'Model call retry refused' });
    return held;
  }
}
async function nativeGrant(context: Context, binding: ReturnType<typeof child>,
  reservation: NativeReservation, store = context.nats.store, actor = context.actor)
{
  const checked = await context.credentials.check(context.headers);
  const turn = parseTurnToken(claims(context, binding));
  const computer = { assistant: 'assistant', computer: 'computer', generation: 1 };
  const started = performance.now();
  const nativeTurn = {
    computer, turn, computerSequence: checked.sequence, started, deadline: started + 10_000,
  };
  return reserveNativeCall(actor, store, context.binding, nativeTurn, reservation);
}
async function refusedRoute(context: Context, binding: ReturnType<typeof child>, url: string,
  expected: string)
{
  const token = await context.sign(claims(context, binding), 'decision-service');
  const headers = { ...context.headers, 'x-turn-token': token, 'session-id': binding.threadId };
  const options = { method: 'POST', headers, body: 'not json' };
  const response = await fetch(`${url}/authorize`, options);
  const deniedStatus = expect(response.status);
  deniedStatus.toBe(403);
  const result = publicRefusalSchema.parse(await response.json());
  const refusalMessage = expect(result.error);
  refusalMessage.toBe(expected);
  const audit = await history(context.store, `decision-${result.requestId}`, 'test');
  const refusalAudit = expect(audit[0]?.event.data);
  refusalAudit.toMatchObject({ outcome: resultExamples.Denied });
}
async function settle(context: Context, id: string, cents: number)
{
  const evidence = [{ kind: resultExamples.Receipt, reference: 'receipt',
    digest: '0'.repeat(64), amountCents: cents }];
  const data = { reservationId: id, permitId: id, settledCents: cents, outcome: resultExamples.Settled,
    resolvedBy: 'owner', evidence };
  const saved = envelope('test', `effect-${id}`, 'effect.resolved', data);
  const event = { ...saved, principal: { kind: accessExamples.Human, id: 'owner' } };
  await context.nats.seed([event]);
  await context.actor.settleRecorded(id, event.id);
}
async function refusesRoot(change: string)
{
  const context = await setup();
  try {
    const binding = child(context, 'refused');
    if (change === changeExamples.Missing)
      binding.rootId = missingRoot;
    if (change === changeExamples.Foreign) {
      const foreign = { ...allowance, turnId: foreignTurn, threadId: foreignTurn,
        payingGroupId: 'another-group' };
      binding.rootId = (await context.actor.setRootAllowance(foreign)).rootId;
    }
    if (change === changeExamples.Generation)
      binding.generation = 2;
    if (change === changeExamples.CallerBudget) {
      const suppliedBudget = { allowanceCents: 9000 };
      Object.assign(binding, suppliedBudget);
    }
    if (change === changeExamples.Payer)
      binding.payingGroupId = 'another-group';
    if (change === changeExamples.Ended) {
      const closed = { ...start, status: resultExamples.Completed };
      await context.append('computer-assistant', 'computer.turn_closed', closed);
    }
    const position = await context.nats.store.head();
    const ttl = change === changeExamples.Stale ? -1 : 120;
    const refusedAdmission = expect(admit(context, binding, ttl)).rejects;
    await refusedAdmission.toThrow();
    const unchangedPosition = expect(await context.nats.store.head());
    unchangedPosition.toBe(position);
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(0);
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    await close(context);
  }
}
it.each([
  changeExamples.Missing, changeExamples.Foreign, changeExamples.Generation,
  changeExamples.Ended, changeExamples.Stale, changeExamples.CallerBudget, changeExamples.Payer,
])(
  'refuses a %s root binding before saving a descendant', refusesRoot);

async function racesCapacity()
{
  const context = await setup();
  try {
    const first = child(context, 'first');
    const second = child(context, 'second');
    await admit(context, first);
    await admit(context, second);
    const settled = await context.actor.beginCall(rootCall, undefined, undefined,
      context.root.rootId);
    await settle(context, settled, 240);
    await context.actor.beginCall(rootCall, undefined, undefined, context.root.rootId);
    const initialTotals = expect(rootTotals(context.actor.state, context.root.rootId));
    initialTotals.toEqual({
      settledCents: 240, heldCents: 0, availableCents: 760 });
    await Promise.all([
      refusedRoute(context, first, context.options.decisionUrl, 'Native delegation is disabled'),
      refusedRoute(context, second, context.replica.url, 'Native delegation is disabled'),
    ]);
    // Exercise internal authorisation while both HTTP services remain disabled.
    const firstHolds = expect(context.actor.state.reservations);
    firstHolds.toHaveLength(2);
    const [firstId, secondId] = await Promise.all([
      startCall(context, first, requestBody), startCall(context, second, requestBody, context.store),
    ]);
    const finalHolds = expect(context.actor.state.reservations);
    finalHolds.toHaveLength(4);
    const refusedTotals = expect(rootTotals(context.actor.state, context.root.rootId).availableCents);
    refusedTotals.toBe(760);
    await settle(context, firstId, 400);
    await settle(context, secondId, 361);
    const stopReason = expect(context.root.stop);
    stopReason.toBeUndefined();
    const held = context.actor.state.reservations[2]!;
    const attemptedTurns = expect([first.turnId, second.turnId]);
    attemptedTurns.toContain(held.call.turnId);
    const reservationRoot = expect(held.rootId);
    reservationRoot.toBe(context.root.rootId);
    const heldDetails = expect(held.call);
    heldDetails.toMatchObject({ payingGroupId: allowance.payingGroupId,
      providerId: start.providerId, bindingSequence: start.bindingSequence });
    await refusedRoute(context, second, context.replica.url,
      'Native delegation is disabled');
    const input = { assistantId: 'assistant', conversationId: 'conversation',
      turnId: first.turnId, threadId: first.threadId, requesterId: 'alice',
      task: 'native_descendant', model: start.model };
    const disabledCredential = expect(context.credentials.turn(input)).rejects;
    await disabledCredential.toThrow('Native delegation is disabled');
    const totals = rootTotals(context.actor.state, context.root.rootId);
    const heldTotals = expect(totals);
    heldTotals.toEqual({ settledCents: 1001, heldCents: 0, availableCents: 0 });
    const otherBinding = { ...allowance, turnId: 'other', threadId: 'other' };
    const other = await context.actor.setRootAllowance(otherBinding);
    const otherCall = { ...rootCall, turnId: 'other', threadId: 'other' };
    await context.actor.beginCall(otherCall, undefined, undefined, other.rootId);
    const recovered = new BudgetActor(context.store, 'test', context.actor.now);
    await recovered.start();
    const recoveredTotals = expect(rootTotals(recovered.state, context.root.rootId));
    recoveredTotals.toEqual(totals);
    const repeatReservation = expect(startCall(context, first, JSON.stringify({ ...body, input: 'next' }),
      context.store, recovered)).rejects;
    await repeatReservation.toThrow();
    const replayTotals = expect(rootTotals(recovered.state, context.root.rootId));
    replayTotals.toEqual(totals);
    const replayedDispatches = expect(recovered.state.dispatches);
    replayedDispatches.toHaveLength(0);
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    await close(context);
  }
}
it('shares settled costs across replicas and blocks the next paid call on that root after replay',
  racesCapacity);

async function settlesOnce()
{
  const context = await setup();
  try {
    const first = child(context, 'first');
    const second = child(context, 'second');
    await admit(context, first);
    await admit(context, second);
    const firstHold = await startCall(context, first, requestBody);
    const secondHold = await startCall(context, second, requestBody, context.store);
    await settle(context, firstHold, 180);
    await settle(context, secondHold, 120);
    await settle(context, secondHold, 120);
    const initialTotals = expect(rootTotals(context.actor.state, context.root.rootId));
    initialTotals.toEqual({
      settledCents: 300, heldCents: 0, availableCents: 700 });
    const unsent = await startCall(context, first, JSON.stringify({ ...body, input: 'unsent' }));
    const unknown = await startCall(context, second, JSON.stringify({ ...body, input: 'unknown' }));
    await context.actor.uncertain(unknown, 'settle_timeout');
    await context.actor.releaseUndispatched(unsent);
    const refusedRelease = expect(context.actor.releaseUndispatched(unknown)).rejects;
    await refusedRelease.toThrow();
    const settledTotals = expect(rootTotals(context.actor.state, context.root.rootId));
    settledTotals.toEqual({
      settledCents: 300, heldCents: 0, availableCents: 700 });
    const recovered = new BudgetActor(context.store, 'test', context.actor.now);
    await recovered.start();
    const recoveredTotals = expect(rootTotals(recovered.state, context.root.rootId));
    recoveredTotals.toEqual({
      settledCents: 300, heldCents: 0, availableCents: 700 });
    const dispatches = expect(recovered.state.dispatches);
    dispatches.toHaveLength(0);
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    await close(context);
  }
}
it('settles child calls once and retains uncertain outcomes across replay', settlesOnce);

async function refusesOverrunOrRevocation(change: string)
{
  const context = await setup();
  try {
    const binding = child(context, 'guarded');
    await admit(context, binding);
    const settled = await context.actor.beginCall(rootCall, undefined, undefined,
      context.root.rootId);
    await context.actor.beginCall(rootCall, undefined, undefined, context.root.rootId);
    const cost = change === changeExamples.Overrun ? 1001 : 240;
    await settle(context, settled, cost);
    if (change === changeExamples.Revocation) {
      const revoke = { resourceType: accessExamples.Model, resourceId: start.model,
        granteeKind: accessExamples.Member, granteeId: 'alice', revokedBy: 'alice' };
      await context.append(grantStream(accessExamples.Model, start.model), 'grant.revoked', revoke);
      const savedPermission = expect((await context.auth.use(
        'person', 'alice', accessExamples.Model, start.model)).allowed);
      savedPermission.toBe(true);
    }
    const position = await context.nats.store.head(budgetSubject);
    const reservationAttempt = expect(startCall(context, binding, requestBody)).rejects;
    await reservationAttempt.toThrow();
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(2);
    const dispatchCount = expect(context.actor.state.dispatches);
    dispatchCount.toHaveLength(0);
    const remainingAllowance = expect(rootTotals(context.actor.state, context.root.rootId));
    remainingAllowance.toEqual({
      settledCents: cost, heldCents: 0, availableCents: change === changeExamples.Overrun ? 0 : 760 });
    const unchangedPosition = expect(await context.nats.store.head(budgetSubject));
    unchangedPosition.toBe(position);
    const stopReason = expect(context.root.stop);
    stopReason.toBeUndefined();
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    await close(context);
  }
}
it.each([changeExamples.Overrun, changeExamples.Revocation])(
  'refuses %s before a child call or dispatch despite stale IAM', refusesOverrunOrRevocation);

async function refusesSavedAllowance(field: string, value: string | number)
{
  const patch = { [field]: value };
  const context = await setup(patch);
  try {
    const binding = child(context, 'mismatch');
    const position = await context.nats.store.head();
    const admissionAttempt = expect(admit(context, binding)).rejects;
    await admissionAttempt.toThrow(/^Descendant allowance refused$/u);
    const unchangedPosition = expect(await context.nats.store.head());
    unchangedPosition.toBe(position);
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(0);
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    await close(context);
  }
}
it.each([
  ['requesterId', 'bob'], ['payingGroupId', 'foreign'], ['conversationId', 'foreign'],
  ['turnId', 'foreign'], ['threadId', 'foreign'], ['assistantId', 'foreign'],
  ['computerId', 'foreign'], [changeExamples.Generation, 2],
] as const)('requires the saved allowance %s to match the checked root', refusesSavedAllowance);

async function checksRequestScope()
{
  const context = await setup();
  try {
    const binding = child(context, 'cost');
    await admit(context, binding);
    const position = await context.store.head(budgetSubject);
    const invalid = [{ ...body, model: 'gpt-6-astra' }, { ...body, n: 2 },
      { ...body, max_output_tokens: 15 }, { ...body, max_output_tokens: 2001 },
      { ...body, extra: 'private-value' }];
    for (const requestBody of invalid) {
      const otherModel = expect(startCall(context, binding, JSON.stringify(requestBody)))
        .rejects;
      await otherModel.toThrow(/^Descendant request refused$/u);
      const modelPosition = expect(await context.store.head(budgetSubject));
      modelPosition.toBe(position);
    }
    const badBody = expect(startCall(context, binding, 'private malformed JSON'))
      .rejects;
    await badBody.toThrow(/^Descendant request refused$/u);
    const bodyPosition = expect(await context.store.head(budgetSubject));
    bodyPosition.toBe(position);
    const narrow = child(context, 'unscoped');
    narrow.scopes.models = [];
    await admit(context, narrow);
    const missingScope = expect(startCall(context, narrow, JSON.stringify(body))).rejects;
    await missingScope.toThrow();
    const scopePosition = expect(await context.store.head(budgetSubject));
    scopePosition.toBe(position);
    const id = await startCall(context, binding, JSON.stringify(body));
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toMatchObject([
      { id, amountCents: 0 },
    ]);
  } finally {
    await close(context);
  }
}
it('checks the native request scope before recording a zero-cost authorisation', checksRequestScope);

const rootTurn = { turnId: start.turnId, threadId: start.threadId };
async function fresh()
{}
function dispatch(context: Context, id: string)
{
  const hold = context.actor.state.reservations.find(matches);
  function matches(row: Context['actor']['state']['reservations'][number])
  {
    return row.id === id;
  }
  return { callId: hold!.call.requestId ?? id, decisionId: id, reservationId: id,
    rootId: context.root.rootId, bodyDigest: hold!.bodyDigest ?? '0'.repeat(64),
    modelCall: hold!.call };
}
async function checksNativeDispatch(change: string)
{
  const context = await setup();
  try {
    const binding = child(context, 'dispatch');
    await admit(context, binding);
    const settled = await context.actor.beginCall(rootCall, undefined, undefined,
      context.root.rootId);
    await settle(context, settled, 240);
    await context.actor.beginCall(rootCall, undefined, undefined, context.root.rootId);
    const id = await startCall(context, binding, requestBody);
    const input = dispatch(context, id);
    if (change === changeExamples.Exhaustion) {
      await settle(context, context.actor.state.reservations[1]!.id, 760);
    }
    if (change === changeExamples.Stop) {
      const stop = { conversationId: 'conversation', turnId: start.turnId, requestedBy: 'alice' };
      await context.append('conversation-conversation', 'agent.turn_stop_requested', stop);
      const position = await context.store.head('conversation-conversation');
      await context.actor.stopRoot(context.root.rootId, 'requester_stop',
        'conversation-conversation', position);
    }
    if (change === changeExamples.Stop || change === changeExamples.Exhaustion) {
      const refusedDispatch = expect(context.actor.admitDispatch(input, fresh, undefined, rootTurn)).rejects;
      await refusedDispatch.toThrow();
      const remainingHold = expect(rootTotals(context.actor.state, context.root.rootId));
      remainingHold.toEqual({
        settledCents: change === changeExamples.Exhaustion ? 1000 : 240, heldCents: 0,
        availableCents: change === changeExamples.Exhaustion ? 0 : 760 });
      const rows = await history(context.store, 'budget-test', 'test');
      const settlement = expect(rows.at(-1)?.event);
      settlement.toMatchObject({ type: budgetExamples.Settled,
        data: { reservationId: id, settledCents: 0, outcome: resultExamples.NotDispatched } });
      const dispatchCount = expect(context.actor.state.dispatches);
      dispatchCount.toHaveLength(0);
      return;
    }
    const original = context.actor.store.append.bind(context.actor.store);
    async function append(command: Parameters<typeof original>[0])
    {
      const result = await original(command);
      const event = commandTypeSchema.parse(command.event);
      if (event.type === budgetExamples.DispatchAdmitted) {
        throw new Error('Lost admission reply');
      }
      return result;
    }
    if (change === changeExamples.LostReply) {
      const replyLoss = vi.spyOn(context.actor.store, 'append');
      replyLoss.mockImplementation(append);
    }
    const admitted = context.actor.admitDispatch(input, fresh, undefined, rootTurn);
    if (change === changeExamples.LostReply) {
      const reservationReply = expect(admitted).rejects;
      await reservationReply.toThrow('Lost admission reply');
    } else {
      await admitted;
    }
    vi.restoreAllMocks();
    const recovered = new BudgetActor(context.store, 'test', context.actor.now);
    await recovered.start();
    const repeatDispatch = expect(recovered.admitDispatch(input, fresh, undefined, rootTurn)).rejects;
    await repeatDispatch.toThrow();
    const replayedDispatches = expect(recovered.state.dispatches);
    replayedDispatches.toHaveLength(1);
    const remainingHold = expect(rootTotals(recovered.state, context.root.rootId).heldCents);
    remainingHold.toBe(0);
  } finally {
    vi.restoreAllMocks();
    await close(context);
  }
}
it.each(['open', changeExamples.LostReply, changeExamples.Stop, changeExamples.Exhaustion])(
  'checks the native root at dispatch: %s', checksNativeDispatch);

async function checksQueuedAccess()
{
  const context = await setup({ allowanceCents: 1 });
  const release = Promise.withResolvers<void>();
  try {
    const binding = child(context, 'queued');
    await admit(context, binding);
    const entered = Promise.withResolvers<void>();
    async function holdQueue()
    {
      entered.resolve();
      await release.promise;
    }
    const blocking = context.actor.beginCall(rootCall, holdQueue, undefined, context.root.rootId);
    // Keep early refusals visible when a queue signal cannot arrive.
    await Promise.race([entered.promise, blocking]);
    const queued = Promise.withResolvers<void>();
    const original = context.actor.beginCall.bind(context.actor);
    function reserveCall(...args: Parameters<typeof original>)
    {
      queued.resolve();
      return original(...args);
    }
    const interceptGrant = vi.spyOn(context.actor, 'beginCall');
    interceptGrant.mockImplementation(reserveCall);
    const pending = startCall(context, binding, requestBody);
    const pendingRejection = expect(pending).rejects;
    const refused = pendingRejection.toThrow();
    await Promise.race([queued.promise, pending]);
    const revoke = { resourceType: accessExamples.Model, resourceId: start.model,
      granteeKind: accessExamples.Member, granteeId: 'alice', revokedBy: 'alice' };
    await context.append(grantStream(accessExamples.Model, start.model), 'grant.revoked', revoke);
    release.resolve();
    await blocking;
    await refused;
    const stopReason = expect(context.root.stop);
    stopReason.toBeUndefined();
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(1);
    const childCall = { ...rootCall, turnId: binding.turnId, threadId: binding.threadId };
    const queuedAttempt = expect(original(childCall, undefined, undefined, context.root.rootId,
      undefined, rootTurn)).rejects;
    await queuedAttempt.toThrow('Descendant access check required');
  } finally {
    release.resolve();
    vi.restoreAllMocks();
    await close(context);
  }
}
it('requires fresh native access and refuses queued revocation without stopping the root',
  checksQueuedAccess);

async function checksAllowanceRead(stop: boolean)
{
  const context = await setup();
  try {
    const binding = child(context, 'allowance');
    const computerPosition = await context.store.head('computer-assistant');
    let checking = false;
    let preloaded = false;
    let grantsLoaded = false;
    const originalRead = context.store.readStream.bind(context.store);
    const originalHead = context.store.head.bind(context.store);
    async function* readStream(...args: Parameters<typeof originalRead>)
    {
      if (args[0] === budgetSubject) {
        if (checking) {
          const laterPosition = expect(args[1]);
          laterPosition.toBeGreaterThan(1);
        } else {
          preloaded = true;
        }
      }
      yield* originalRead(...args);
      if (args[0] === grantStream(accessExamples.Model, start.model))
        grantsLoaded = true;
    }
    async function head(...args: Parameters<typeof originalHead>)
    {
      if (args[0] === undefined && grantsLoaded && !checking) {
        checking = true;
        const historyLoaded = expect(preloaded);
        historyLoaded.toBe(true);
        if (stop) {
          const data = { rootId: context.root.rootId, reason: resultExamples.Exhausted,
            attemptedBoundCents: 1001, availableCents: 1000 };
          await context.append(budgetSubject, budgetExamples.RootStopped, data);
        }
      }
      return originalHead(...args);
    }
    const readHistory = vi.spyOn(context.store, 'readStream');
    readHistory.mockImplementation(readStream);
    const positionRead = vi.spyOn(context.store, 'head');
    positionRead.mockImplementation(head);
    const pending = admit(context, binding);
    if (stop) {
      const admissionAttempt = expect(pending).rejects;
      await admissionAttempt.toThrow('Descendant allowance refused');
    } else {
      await pending;
    }
    const checkedAccess = expect(checking);
    checkedAccess.toBe(true);
    const rows = await history(context.nats.store, `delegation-${binding.delegationId}`, 'test');
    const recordCount = expect(rows);
    recordCount.toHaveLength(stop ? 0 : 1);
    if (stop) {
      const computerHead = expect(await context.store.head('computer-assistant'));
      computerHead.toBe(computerPosition);
    }
  } finally {
    vi.restoreAllMocks();
    await close(context);
  }
}
it.each([false, true])('preloads allowance and renews it after another writer stops: %s',
  checksAllowanceRead);

const responseSchema = z.instanceof(IncomingMessage);
const refusalSchema = z.object({ error: z.string() });
const unexpectedResponse = 'Unexpected response';

/** Wait for the actual HTTP response without sending the declared request body. */
async function incomingResponse(outgoing: ClientRequest): Promise<IncomingMessage>
{
  const checked = responseSchema.safeParse((await once(outgoing, 'response'))[0]);
  if (!checked.success)
    throw new Error(unexpectedResponse);
  return checked.data;
}

/** Accept only bytes from the server before comparing the original refusal. */
async function refusalBody(response: NodeJS.ReadableStream)
{
  const chunks: Buffer[] = [];
  for await (const chunk of response) {
    if (!Buffer.isBuffer(chunk))
      throw new Error(unexpectedResponse);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function refusesWithoutReadingBody()
{
  const context = await setup();
  try {
    const binding = child(context, 'route');
    await admit(context, binding);
    const token = await context.sign(claims(context, binding), 'decision-service');
    const raw = JSON.stringify(body);
    const headers = { ...context.headers, 'x-turn-token': token, 'session-id': binding.threadId,
      'content-length': Buffer.byteLength(raw) };
    const options = { method: 'POST', headers };
    const outgoing = request(`${context.options.decisionUrl}/authorize`, options);
    const responseReady = incomingResponse(outgoing);
    outgoing.flushHeaders();
    // Wait for refusal before sending any of the declared, valid body.
    const response = await responseReady;
    const bytes = await refusalBody(response);
    outgoing.end(raw);
    const refusalStatus = expect(response.statusCode);
    refusalStatus.toBe(403);
    const parsed = refusalSchema.parse(JSON.parse(bytes.toString()));
    const refusal = expect(parsed);
    refusal.toMatchObject({ error: 'Native delegation is disabled' });
    const reservations = expect(context.actor.state.reservations);
    reservations.toHaveLength(0);
  } finally {
    await close(context);
  }
}
it('refuses a valid native route before reading any body bytes', refusesWithoutReadingBody);

async function recoversNativeRootTurn()
{
  const context = await setup();
  try {
    const binding = child(context, 'retry');
    await admit(context, binding);
    const call = { ...rootCall, requestId: 'original', contextDigest: binding.delegationId,
      turnId: binding.turnId, threadId: binding.threadId };
    const retry = { retryDigest: '1'.repeat(64), bodyDigest: '2'.repeat(64) };
    const id = await context.actor.beginCall(call, fresh, undefined,
      context.root.rootId, retry, rootTurn);
    const again = { ...call, requestId: 'replacement' };
    const newAttempt = expect(await context.actor.beginCall(again, fresh, undefined,
      context.root.rootId, retry, rootTurn));
    newAttempt.toBe(id);
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(1);
    const initialHold = expect(context.actor.state.reservations[0]?.call.requestId);
    initialHold.toBe('original');
    const changed = { ...dispatch(context, id), callId: 'original', bodyDigest: '0'.repeat(64) };
    const dispatchAttempt = expect(context.actor.admitDispatch(changed, fresh, undefined, rootTurn))
      .rejects;
    await dispatchAttempt.toThrow('Reservation binding changed');
    const remainingHold = expect(rootTotals(context.actor.state, context.root.rootId).heldCents);
    remainingHold.toBe(0);
    for (const patch of [{ payingGroupId: 'changed' }, { priceTableId: 'changed' },
      { contextDigest: '3'.repeat(64) }]) {
      const altered = { ...again, ...patch };
      const replacementCall = expect(context.actor.beginCall(altered, fresh, undefined,
        context.root.rootId, retry, rootTurn)).rejects;
      await replacementCall.toThrow('Model call retry refused');
      const replacementHold = expect(rootTotals(context.actor.state, context.root.rootId).heldCents);
      replacementHold.toBe(0);
    }
  } finally {
    await close(context);
  }
}
it('keeps the native root turn on actor retry and refuses changed bindings without release',
  recoversNativeRootTurn);

async function recoversNativeHold()
{
  const context = await setup();
  try {
    const binding = child(context, 'lost-hold');
    await admit(context, binding);
    const append = context.actor.store.append.bind(context.actor.store);
    async function loseReply(command: Parameters<typeof append>[0])
    {
      const result = await append(command);
      const event = commandTypeSchema.parse(command.event);
      if (event.type === budgetExamples.Reserved) {
        return { status: resultExamples.Unavailable, cause: new Error('Lost reserve reply') };
      }
      return result;
    }
    const replyLoss = vi.spyOn(context.actor.store, 'append');
    replyLoss.mockImplementation(loseReply);
    const missingReply = expect(startCall(context, binding, requestBody)).rejects;
    await missingReply.toThrow();
    vi.restoreAllMocks();
    await context.restartActor();
    const original = context.actor.state.reservations[0]!;
    const recoveredId = expect(await startCall(context, binding, requestBody));
    recoveredId.toBe(original.id);
    const recoveredCount = expect(context.actor.state.reservations);
    recoveredCount.toHaveLength(1);
    const recoveredAmount = expect(context.actor.state.reservations[0]?.amountCents);
    recoveredAmount.toBe(0);
    const requestType = expect(typeof original.call.requestId);
    requestType.toBe('string');
    const originalRequestId = expect(original.call.requestId).not;
    originalRequestId.toBe('');
    const allow = allowNative(context, binding);
    const retryRequest = {
      raw: requestBody, callId: `call-${binding.turnId}-${requestBody}`, allow,
    };
    const granted = await nativeGrant(context, binding, retryRequest);
    const grantIds = expect(granted);
    grantIds.toEqual({ reservationId: original.id, requestId: original.call.requestId });
    const finalReservations = expect(context.actor.state.reservations);
    finalReservations.toHaveLength(1);
    const dispatchCount = expect(context.actor.state.dispatches);
    dispatchCount.toHaveLength(1);
    const dispatchId = expect(context.actor.state.dispatches[0]?.callId);
    dispatchId.toBe(original.call.requestId);
  } finally {
    vi.restoreAllMocks();
    await close(context);
  }
}
it('recovers one native call and its original ids after a lost append reply and writer restart',
  recoversNativeHold);

function allowNative(context: Context, binding: ReturnType<typeof child>)
{
  async function allow(reservationId: string, requestId: string)
  {
    const payload = { requestId, route: accessExamples.Model,
      outcome: resultExamples.Allowed, reason: resultExamples.ModelAllowed,
      contextDigest: binding.delegationId, permitId: reservationId };
    const event = envelope('test', `decision-${requestId}`, budgetExamples.DecisionRecorded, payload);
    const command = { event, expectedSequence: 0, historyChecked: true as const };
    const result = await context.store.append(command);
    if (result.status !== resultExamples.Appended)
      throw new Error('Decision save unavailable');
    return event.id;
  }
  return allow;
}
async function recoversNativeDecision(failure: string)
{
  const context = await setup();
  try {
    const binding = child(context, 'decision');
    await admit(context, binding);
    const allow = allowNative(context, binding);
    const append = context.store.append.bind(context.store);
    let savedDecision: string | undefined;
    async function loseDecisionReply(command: Parameters<typeof append>[0])
    {
      const result = await append(command);
      const event = recordedDecisionSchema.parse(command.event);
      if (event.type === budgetExamples.DecisionRecorded) {
        savedDecision = event.id;
        throw new Error('Lost decision reply');
      }
      return result;
    }
    const replyLoss = vi.spyOn(context.store, 'append');
    replyLoss.mockImplementation(loseDecisionReply);
    const read = context.actor.store.readStream.bind(context.actor.store);
    async function* unknownDecision(...args: Parameters<typeof read>)
    {
      if (savedDecision && args[0].startsWith('decision-')) {
        throw new Error('Decision read unavailable');
      }
      yield* read(...args);
    }
    if (failure === changeExamples.UnknownRead) {
      const unreadableDecision = vi.spyOn(context.actor.store, 'readStream');
      unreadableDecision.mockImplementation(unknownDecision);
      const unreadableRequest = { raw: requestBody, callId: verifiedCallId, allow };
      const unreadableResult = expect(nativeGrant(context, binding, unreadableRequest)).rejects;
      await unreadableResult.toThrow(/^Model call retry refused$/u);
      const remainingHold = expect(rootTotals(context.actor.state, context.root.rootId).heldCents);
      remainingHold.toBe(0);
      const dispatchCount = expect(context.actor.state.dispatches);
      dispatchCount.toHaveLength(0);
      vi.restoreAllMocks();
      await context.restartActor();
    }
    const recoveredCallRequest = { raw: requestBody, callId: verifiedCallId, allow };
    const granted = await nativeGrant(context, binding, recoveredCallRequest);
    const recoveredCount = expect(context.actor.state.reservations);
    recoveredCount.toHaveLength(1);
    const recoveredDispatch = expect(context.actor.state.dispatches);
    recoveredDispatch.toMatchObject([
      { reservationId: granted.reservationId, callId: granted.requestId,
        decisionId: savedDecision, rootId: context.root.rootId },
    ]);
    const decisions = await history(context.store, `decision-${granted.requestId}`, 'test');
    const decisionCount = expect(decisions);
    decisionCount.toHaveLength(1);
    const recordedId = expect(decisions[0]?.event.id);
    recordedId.toBe(savedDecision);
    const position = await context.store.head();
    const repeatCallRequest = { raw: requestBody, callId: verifiedCallId, allow };
    const repeatCallResult = expect(nativeGrant(context, binding, repeatCallRequest)).rejects;
    await repeatCallResult.toThrow();
    const unchangedPosition = expect(await context.store.head());
    unchangedPosition.toBe(position);
    const finalHold = expect(rootTotals(context.actor.state, context.root.rootId).heldCents);
    finalHold.toBe(0);
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    vi.restoreAllMocks();
    await close(context);
  }
}
it.each([changeExamples.LostReply, changeExamples.UnknownRead])(
  'recovers the exact native allow after %s',
  recoversNativeDecision);

async function refusesChangedNativeRetry(field: string)
{
  const context = await setup();
  try {
    const binding = child(context, 'changed');
    await admit(context, binding);
    const raw = requestBody;
    const id = await startCall(context, binding, raw);
    const saved = context.actor.state.reservations[0]!;
    const call = { ...saved.call, requestId: 'replacement' };
    let changedRaw = raw;
    if (field === changeExamples.Body)
      changedRaw += ' ';
    else if (field === changeExamples.Generation)
      call.generation = 2;
    else
      Reflect.set(call, field, 'changed');
    const native = { callId: `call-${binding.turnId}-${raw}`, accessExpiresAt: Date.now() + 2000,
      rootId: context.root.rootId, rootTurn };
    const allow = allowNative(context, binding);
    const position = await context.store.head();
    const changedCall = expect(grantModelCall(context.actor, call, changedRaw, fresh,
      undefined, allow, native)).rejects;
    await changedCall.toThrow(/^Model call retry refused$/u);
    const unchangedPosition = expect(await context.store.head());
    unchangedPosition.toBe(position);
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(1);
    const originalDetails = expect(saved);
    originalDetails.toMatchObject({ id, amountCents: 0 });
    const settlement = expect(saved.settledCents);
    settlement.toBeUndefined();
    const dispatchCount = expect(context.actor.state.dispatches);
    dispatchCount.toHaveLength(0);
    // Also refuse an unverified native claim before it can close the saved call.
    const changed = { ...binding, threadId: foreignTurn };
    const unverifiedRequest = { raw, callId: native.callId, allow };
    const unverifiedResult = expect(nativeGrant(context, changed, unverifiedRequest)).rejects;
    await unverifiedResult.toThrow();
    const unverifiedPosition = expect(await context.store.head());
    unverifiedPosition.toBe(position);
  } finally {
    await close(context);
  }
}
it.each([
  changeExamples.Body, 'payingGroupId', 'priceTableId', accessExamples.Model,
  'contextDigest', changeExamples.Generation,
])(
  'refuses native retry with changed %s without replacement or release', refusesChangedNativeRetry);

async function racesNativeRecovery()
{
  const context = await setup();
  try {
    const binding = child(context, 'race');
    await admit(context, binding);
    const id = await startCall(context, binding, requestBody);
    const original = context.actor.state.reservations[0]!;
    const ready = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const allow = allowNative(context, binding);
    let arrivals = 0;
    async function pausedAllow(reservationId: string, requestId: string)
    {
      arrivals++;
      if (arrivals === 2)
        ready.resolve();
      await release.promise;
      return allow(reservationId, requestId);
    }
    async function leader()
    {
      const actor = new BudgetActor(context.store, 'test', context.actor.now);
      await actor.start();
      const callId = `call-${binding.turnId}-${requestBody}`;
      const attempt = { raw: requestBody, callId, allow: pausedAllow };
      const first = nativeGrant(context, binding, attempt, context.store, actor);
      const second = nativeGrant(context, binding, attempt, context.nats.store, actor);
      const replies = Promise.allSettled([first, second]);
      await ready.promise;
      let otherStarted = false;
      function otherLeader()
      {
        otherStarted = true;
        return Promise.resolve();
      }
      const secondLeader = expect(context.db.lock!('budget-leader:test', otherLeader, { timeoutMs: 30 }))
        .rejects;
      await secondLeader.toThrow();
      const competingLeader = expect(otherStarted);
      competingLeader.toBe(false);
      release.resolve();
      const results = await replies;
      function succeeded(result: typeof results[number])
      {
        return result.status === resultExamples.Fulfilled;
      }
      const successfulAttempts = expect(results.filter(succeeded));
      successfulAttempts.toEqual([
        { status: resultExamples.Fulfilled, value: { reservationId: id, requestId: original.call.requestId } },
      ]);
      const reservationCount = expect(actor.state.reservations);
      reservationCount.toHaveLength(1);
      const dispatchCount = expect(actor.state.dispatches);
      dispatchCount.toHaveLength(1);
      const decisions = await history(context.store, `decision-${original.call.requestId}`, 'test');
      const decisionCount = expect(decisions);
      decisionCount.toHaveLength(1);
      const savedDecisionId = expect(actor.state.dispatches[0]?.decisionId);
      savedDecisionId.toBe(decisions[0]?.event.id);
      const alreadyUsedRequest = { raw: requestBody, callId, allow };
      const alreadyUsedResult = expect(nativeGrant(context, binding, alreadyUsedRequest)).rejects;
      await alreadyUsedResult.toThrow();
      const providerCalls = expect(context.received());
      providerCalls.toBe(0);
    }
    await context.db.lock!('budget-leader:test', leader);
  } finally {
    await close(context);
  }
}
it('reloads one leased writer and admits only one competing native retry', racesNativeRecovery);

async function refusesNativeDispatchAfterDecision(change: string)
{
  const context = await setup();
  try {
    const binding = child(context, 'after-decision');
    await admit(context, binding);
    const allow = allowNative(context, binding);
    async function saveThenChange(reservationId: string, requestId: string)
    {
      const decisionId = await allow(reservationId, requestId);
      if (change === changeExamples.Stop) {
        const stop = { conversationId: 'conversation', turnId: start.turnId, requestedBy: 'alice' };
        await context.append('conversation-conversation', 'agent.turn_stop_requested', stop);
        const position = await context.store.head('conversation-conversation');
        await context.actor.stopRoot(context.root.rootId, 'requester_stop',
          'conversation-conversation', position);
      } else if (change === changeExamples.Deadline) {
        const monotonicClock = vi.spyOn(performance, 'now');
        monotonicClock.mockReturnValue(performance.now() + elapsedAccessMs);
      }
      return decisionId;
    }
    const append = context.actor.store.append.bind(context.actor.store);
    async function lostAdmission(command: Parameters<typeof append>[0])
    {
      const result = await append(command);
      const event = commandTypeSchema.parse(command.event);
      if (event.type === budgetExamples.DispatchAdmitted) {
        return { status: resultExamples.Unavailable, cause: new Error('Lost admission reply') };
      }
      return result;
    }
    if (change === changeExamples.LostAdmission) {
      const missingReply = vi.spyOn(context.actor.store, 'append');
      missingReply.mockImplementation(lostAdmission);
    }
    const interruptedRequest = { raw: requestBody, callId: verifiedCallId, allow: saveThenChange };
    const interruptedResult = expect(nativeGrant(context, binding, interruptedRequest)).rejects;
    await interruptedResult.toThrow(/^Model call retry refused$/u);
    vi.restoreAllMocks();
    if (change === changeExamples.Deadline) {
      // Keep the saved wall-clock expiry elapsed when the restarted actor checks it.
      const wallClock = vi.spyOn(Date, 'now');
      wallClock.mockReturnValue(Date.now() + elapsedAccessMs);
    }
    await context.restartActor();
    const saved = context.actor.state.reservations[0]!;
    const position = await context.store.head();
    const replayedRequest = { raw: requestBody, callId: verifiedCallId, allow };
    const replayedResult = expect(nativeGrant(context, binding, replayedRequest)).rejects;
    await replayedResult.toThrow();
    const unchangedPosition = expect(await context.store.head());
    unchangedPosition.toBe(position);
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(1);
    if (change === changeExamples.LostAdmission) {
      const settlement = expect(saved.settledCents);
      settlement.toBeUndefined();
      const dispatchCount = expect(context.actor.state.dispatches);
      dispatchCount.toHaveLength(1);
      const remainingHold = expect(rootTotals(context.actor.state, context.root.rootId).heldCents);
      remainingHold.toBe(0);
    } else {
      const dispatchCount = expect(context.actor.state.dispatches);
      dispatchCount.toHaveLength(0);
      if (change === changeExamples.Deadline) {
        const originalSettlement = expect(saved.settledCents);
        originalSettlement.toBeUndefined();
        const remainingHold = expect(rootTotals(context.actor.state, context.root.rootId).heldCents);
        remainingHold.toBe(0);
        // Release only in a later operation that checks the existing unsent evidence.
        await context.actor.releaseUndispatched(saved.id);
      }
      const finalSettlement = expect(saved.settledCents);
      finalSettlement.toBe(0);
      const finalHold = expect(rootTotals(context.actor.state, context.root.rootId).heldCents);
      finalHold.toBe(0);
    }
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    vi.restoreAllMocks();
    await close(context);
  }
}
it.each([changeExamples.Stop, changeExamples.Deadline, changeExamples.LostAdmission])(
  'refuses native dispatch after %s and retains only potentially sent work',
  refusesNativeDispatchAfterDecision);

async function preservesNativeDeadline(restart: boolean, expireDuringDecision: boolean)
{
  const context = await setup();
  try {
    const binding = child(context, 'original-deadline');
    await admit(context, binding);
    const originalClock = Date.now();
    const originalPerformance = performance.now();
    let elapsed = 0;
    function wallClock()
    {
      return originalClock + elapsed;
    }
    function monotonicClock()
    {
      return originalPerformance + elapsed;
    }
    const dateClock = vi.spyOn(Date, 'now');
    dateClock.mockImplementation(wallClock);
    const performanceClock = vi.spyOn(performance, 'now');
    performanceClock.mockImplementation(monotonicClock);
    const id = await startCall(context, binding, requestBody);
    const saved = context.actor.state.reservations[0]!;
    elapsed = expireDuringDecision ? 1700 : 2100;
    if (restart) {
      await context.restartActor();
    }
    const position = await context.store.head(budgetSubject);
    const allow = allowNative(context, binding);
    async function delayedDecision(reservationId: string, requestId: string)
    {
      const decisionId = await allow(reservationId, requestId);
      elapsed += 400;
      return decisionId;
    }
    const delayedRequest = {
      raw: requestBody, callId: `call-${binding.turnId}-${requestBody}`, allow: delayedDecision,
    };
    const delayedResult = expect(nativeGrant(context, binding, delayedRequest)).rejects;
    await delayedResult.toThrow(/^Model call retry refused$/u);
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(1);
    const originalReservation = expect(context.actor.state.reservations[0]?.id);
    originalReservation.toBe(id);
    const dispatchCount = expect(context.actor.state.dispatches);
    dispatchCount.toHaveLength(0);
    const decisions = await history(context.store, `decision-${saved.call.requestId}`, 'test');
    if (expireDuringDecision) {
      const savedDecisions = expect(decisions);
      savedDecisions.toHaveLength(1);
      const settlement = expect(context.actor.state.reservations[0]?.settledCents);
      settlement.toBe(0);
    } else {
      const savedDecisions = expect(decisions);
      savedDecisions.toHaveLength(0);
      const unchangedPosition = expect(await context.store.head(budgetSubject));
      unchangedPosition.toBe(position);
      const remainingHold = expect(rootTotals(context.actor.state, context.root.rootId).heldCents);
      remainingHold.toBe(0);
    }
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    vi.restoreAllMocks();
    await close(context);
  }
}
it.each([[false, false], [true, false], [false, true], [true, true]])(
  'keeps the original native expiry; restart=%s, expiry during decision=%s',
  preservesNativeDeadline);
