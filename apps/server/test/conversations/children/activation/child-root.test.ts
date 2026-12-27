/** @file Check that a side chat can reserve only the reviewed spending allowance. */
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { grantStream } from '@opencrane/authz/members';
import { readBudget } from '@opencrane/budgets-pages';
import { allocateChildRoot } from '@opencrane/conversations/children/root';
import type { ChildBudget } from '@opencrane/conversations/children/requests/types';
import { activateRequestedChild } from '@opencrane/conversations/children/activation';
import { addChildFirstInput, createRequestedChild, requestChild, retryChildRequest }
  from '@opencrane/conversations/children/requests';
import { history } from '@opencrane/event-store/event-history';
import {
  childRequestedDataSchema,
  childStartFailedEventSchema,
} from '@opencrane/events-conversations-children/request';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets } from '@opencrane/budgets-accounting';
import { rootTotals } from '@opencrane/models/root-budget';
import { conversations } from '@opencrane/projections/conversations';
import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../../support/process/events/duplicate-window.ts';
import {
  ChatEvent, Reply, ChildEvent, ChatAccess, MessageField, ChildFailure,
} from '../wire-examples.ts';
import { CreationField, Allowance, AllocationError, BudgetChange } from './activation-cases.ts';

let context: Awaited<ReturnType<typeof summonFixture>>;
let actor: BudgetActor;
const model = 'gpt-6.1-sol';
const selected = { threadId: 'selected-thread', computerId: 'selected-computer', generation: 1 };
async function initialise()
{
  const nats = await shortDuplicateWindowFixture();
  context = await summonFixture(nats);
  for (const [granteeKind, granteeId] of [[ChatAccess.Member, 'alice'], ['assistant', 'helper']]) {
    await context.append(grantStream('model', model), 'grant.given',
      { resourceType: Allowance.Model, resourceId: model, granteeKind, granteeId,
        grantedBy: 'alice' });
  }
  await context.append('computer-helper', 'computer.ready',
    { assistantId: 'helper', computerId: selected.computerId, generation: 1 }, false);
  actor = new BudgetActor(context.nats.store, 'test');
  await actor.start(10_000, 10_000, ChatAccess.Payer);
}
async function close()
{
  await context?.close();
}
beforeAll(initialise, 60_000);
afterAll(close);
afterEach(vi.restoreAllMocks);
async function prepare(allowanceBoundCents = 1000, activate = true)
{
  const input = { ...await context.parent(), payingGroupId: ChatAccess.Payer, allowanceBoundCents };
  const intent = await requestChild(context.options, 'alice', input);
  const data = childRequestedDataSchema.parse(intent.event.data);
  const creation = await createRequestedChild(context.options, 'alice', input);
  await context.auth.handler.handle(creation.event, context.db);
  await addChildFirstInput(context.options, 'alice', input);
  if (activate)
    await activateRequestedChild(context.options, 'alice', input, 1);
  return { input, intent, data };
}
async function seedSavedFailure(saved: Awaited<ReturnType<typeof prepare>>)
{
  // Keep testing old conflicting history even though recovery can no longer create it.
  const data = { conversationId: saved.input.conversationId,
    requestId: saved.input.requestId, childConversationId: saved.data.childConversationId,
    intentEventId: saved.intent.event.id, attempt: 1, stage: 'first_input',
      reason: ChildFailure.AccessRefused };
  const id = `${saved.intent.event.id}-failure`;
  const event = childStartFailedEventSchema.parse({ id, commandId: id, silo: 'test',
    subject: `conversation-${saved.input.conversationId}`, type: ChildEvent.StartFailed,
    source: 'opencrane-server', time: new Date().toISOString(), data,
    principal: { kind: MessageField.System, id: 'opencrane-server' } });
  await context.nats.seed([event]);
}
async function allocatesOnce()
{
  const saved = await prepare();
  const before = await context.nats.store.head();
  const reads = vi.spyOn(context.nats.store, 'readStream');
  const heads = vi.spyOn(context.nats.store, 'head');
  const root = await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  for (const conversationId of [saved.input.conversationId, saved.data.childConversationId]) {
    function matches(call: Parameters<typeof context.nats.store.readStream>)
    {
      return call[0] === `conversation-${conversationId}`;
    }
    const index = reads.mock.calls.findIndex(matches);
    const indexCheck = expect(index);
    indexCheck.toBeGreaterThanOrEqual(0);
    const readsMockIndexCheck = expect(reads.mock.invocationCallOrder[index]);
    readsMockIndexCheck.toBeLessThan(heads.mock.invocationCallOrder[0]!);
  }
  for (const [subject] of heads.mock.calls) {
    if (subject) {
      const subjectCheck = expect(subject);
      subjectCheck.not.toMatch(/^conversation-/u);
    }
  }
  const rootCheck = expect(root);
  rootCheck.toMatchObject({ requesterId: 'alice', assistantId: 'helper',
    conversationId: saved.data.childConversationId, turnId: saved.data.firstInputId,
    threadId: 'selected-thread', computerId: 'selected-computer', generation: 1,
    payingGroupId: ChatAccess.Payer, allowanceCents: 1000 });
  const spendingCheck = expect(rootTotals(actor.state, root.rootId));
  spendingCheck.toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before + 1);
  const rows = await history(context.nats.store, 'budget-test', 'test');
  const rowsLastTypeCheck = expect(rows.at(-1)?.event.type);
  rowsLastTypeCheck.toBe('budget.root_allowance_set');
  const allocationCheck = expect(await allocateChildRoot(context.options,
    actor, 'alice', saved.input, 1, selected));
  allocationCheck
    .toEqual(root);
  const nextPositionCheck = expect(await context.nats.store.head());
  nextPositionCheck.toBe(before + 1);
}
it('allocates the reviewed child root once without holding or spending cents', allocatesOnce);

async function concurrentAndLostReply()
{
  const saved = await prepare();
  const before = await context.nats.store.head();
  const results = await Promise.all([
    allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected),
    allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected),
  ]);
  const resultsEntryCheck = expect(results[0]);
  resultsEntryCheck.toEqual(results[1]);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before + 1);
  const lost = await prepare(777);
  const append = context.nats.store.append.bind(context.nats.store);
  async function lose(command: Parameters<typeof append>[0])
  {
    await append(command);
    return { status: Reply.Unavailable, cause: new Error('Lost reply') };
  }
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  appendSpy.mockImplementationOnce(lose);
  const allocationCheck = expect(allocateChildRoot(context.options, actor,
    'alice', lost.input, 1, selected));
  await allocationCheck
    .rejects.toThrow();
  vi.restoreAllMocks();
  const rows = await history(context.nats.store, 'budget-test', 'test');
  const recorded = rows.at(-1)!;
  const recordedEventTypeCheck = expect(recorded.event.type);
  recordedEventTypeCheck.toBe('budget.root_allowance_set');
  await waitForDuplicateWindow(context.nats);
  actor = new BudgetActor(context.nats.store, 'test');
  await actor.start();
  const afterRestart = await context.nats.store.head();
  const recovered = await allocateChildRoot(context.options, actor, 'alice', lost.input, 1,
    selected);
  const recordedBinding = savedEventFields.parse(recorded.event.data);
  const recoveredCheck = expect(recovered);
  recoveredCheck.toMatchObject(recordedBinding);
  const recoveredAllowanceCentsCheck = expect(recovered.allowanceCents);
  recoveredAllowanceCentsCheck.toBe(777);
  await context.runner.initialise(budgets);
  await context.runner.rebuild(budgets);
  await context.runner.rebuild(conversations);
  const readBudgetDbTestCheck = expect(await readBudget(context.db, 'test'));
  readBudgetDbTestCheck.toEqual(actor.state);
  const nextPositionCheck = expect(await context.nats.store.head());
  nextPositionCheck.toBe(afterRestart);
  const actorStateReservationsCheck = expect(actor.state.reservations);
  actorStateReservationsCheck.toEqual([]);
  const actorStateDispatchesCheck = expect(actor.state.dispatches);
  actorStateDispatchesCheck.toEqual([]);
}
it('recovers concurrent calls and a lost reply after deduplication, restart and replay',
  concurrentAndLostReply);

async function changedBindings()
{
  const saved = await prepare();
  await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  const before = await context.nats.store.head();
  for (const patch of [{ threadId: 'other' }, { computerId: 'other' }, { generation: 2 }]) {
    const changed = { ...selected, ...patch };
    const reason = 'threadId' in patch ? AllocationError.Conflict : AllocationError.ComputerChanged;
    const changedRootCheck = expect(allocateChildRoot(context.options, actor,
      'alice', saved.input, 1, changed));
    await changedRootCheck
      .rejects.toThrow(reason);
  }
  for (const patch of [{ payingGroupId: ChatAccess.Owners }, { allowanceBoundCents: 999 }]) {
    const changed = { ...saved.input, ...patch };
    const allocationCheck = expect(allocateChildRoot(context.options, actor,
      'alice', changed, 1, selected));
    await allocationCheck
      .rejects.toThrow('Child request changed');
  }
  const changedRequest = { ...saved.input, requestId: 'other' };
  const allocationCheck = expect(allocateChildRoot(context.options, actor,
    'alice', changedRequest, 1, selected));
  await allocationCheck
    .rejects.toThrow('Child activation unavailable');
  const retryRootCheck = expect(allocateChildRoot(context.options, actor,
    'bob', saved.input, 1, selected));
  await retryRootCheck
    .rejects.toThrow('Child request unavailable');
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it('refuses changed requester, payer, reviewed allowance and execution choices', changedBindings);

async function unavailableActivation(kind: string)
{
  const saved = await prepare(1000, kind !== BudgetChange.Missing);
  if (kind === BudgetChange.Failed || kind === BudgetChange.Superseded) {
    await seedSavedFailure(saved);
    if (kind === BudgetChange.Superseded) {
      const rows = await history(context.nats.store, `conversation-${saved.input.conversationId}`,
        'test');
      const retry = { retryId: 'retry', failureEventId: rows.at(-1)!.event.id };
      await retryChildRequest(context.options, 'alice', saved.input.conversationId,
        saved.input.requestId, retry);
    }
  }
  const before = await context.nats.store.head();
  const allocationCheck = expect(allocateChildRoot(context.options, actor,
    'alice', saved.input, 1, selected));
  await allocationCheck
    .rejects.toThrow(/Child (activation unavailable|request failed)/u);
  if (kind === BudgetChange.Superseded) {
    const allocationCheck = expect(allocateChildRoot(context.options, actor,
      'alice', saved.input, 2, selected));
    await allocationCheck
      .rejects.toThrow('Child request changed');
  }
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([BudgetChange.Missing, BudgetChange.Failed,
  BudgetChange.Superseded])('refuses %s activation', unavailableActivation);

async function forgedActivation(field: string)
{
  const saved = await prepare();
  const read = context.nats.store.readStream.bind(context.nats.store);
  async function* altered(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      if (row.event.type !== ChildEvent.Activated) {
        yield row;
        continue;
      }
      const data = savedEventFields.parse(row.event.data);
      yield { ...row, event: { ...row.event, data: { ...data, [field]: 'forged' } } };
    }
  }
  const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
  readStreamSpy.mockImplementation(altered);
  const before = await context.nats.store.head();
  const allocationCheck = expect(allocateChildRoot(context.options, actor,
    'alice', saved.input, 1, selected));
  await allocationCheck
    .rejects.toThrow('Child request changed');
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it.each(['intentEventId', 'creationEventId', CreationField.Input, 'requestedBy', 'payingGroupId',
  'attempt'])(
  'refuses a forged activation %s', forgedActivation);

async function missingRecord(type: string)
{
  const saved = await prepare();
  const read = context.nats.store.readStream.bind(context.nats.store);
  async function* omitted(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      const childRecord = row.event.subject === `conversation-${saved.data.childConversationId}`;
      if (row.event.type === type && (childRecord || type === ChildEvent.Requested))
        continue;
      yield row;
    }
  }
  const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
  readStreamSpy.mockImplementation(omitted);
  const before = await context.nats.store.head();
  const allocationCheck = expect(allocateChildRoot(context.options, actor,
    'alice', saved.input, 1, selected));
  await allocationCheck
    .rejects.toThrow(/Child (request|activation)/u);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([ChildEvent.Requested, ChatEvent.Created, ChatEvent.Posted])(
  'refuses allocation without saved %s', missingRecord);

async function closedConversation(parent: boolean)
{
  const saved = await prepare();
  const conversationId = parent ? saved.input.conversationId : saved.data.childConversationId;
  await context.append(`participation-${conversationId}`, ChatEvent.Closed,
    { conversationId, closedBy: 'alice' }, false);
  const before = await context.nats.store.head();
  const allocationCheck = expect(allocateChildRoot(context.options, actor,
    'alice', saved.input, 1, selected));
  await allocationCheck
    .rejects.toThrow('Conversation closed');
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([true, false])('refuses a closed conversation, parent=%s', closedConversation);

async function acceptsAllowance(allowance: number)
{
  const saved = await prepare(allowance);
  await actor.configure({ scope: Allowance.Global, dailyCeilingCents: 1,
    ceilingCents: 1, setBy: 'alice' });
  try {
    const root = await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
    const rootAllowanceCentsCheck = expect(root.allowanceCents);
    rootAllowanceCentsCheck.toBe(allowance);
  } finally {
    await actor.configure({ scope: Allowance.Global, dailyCeilingCents: 10_000,
      ceilingCents: 10_000, setBy: 'alice' });
  }
}
it.each([1, 1000])('keeps a %s cent allowance under a one-cent ceiling', acceptsAllowance);

async function stoppedRoot()
{
  const saved = await prepare(777);
  const root = await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  // Use a saved terminal event to stop the root without revoking the requester's access.
  const terminal = { conversationId: saved.data.childConversationId,
    turnId: saved.data.firstInputId };
  const ended = await context.append(`conversation-${saved.data.childConversationId}`,
    ChatEvent.TurnCompleted, terminal, false);
  const position = await context.nats.store.head(ended.subject);
  await actor.stopRoot(root.rootId, 'turn_ended', ended.subject, position);
  const before = await context.nats.store.head();
  const retried = await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  const retriedStopCheck = expect(retried.stop);
  retriedStopCheck.toMatchObject({ reason: Allowance.Ended });
  const retriedAllowanceCentsCheck = expect(retried.allowanceCents);
  retriedAllowanceCentsCheck.toBe(777);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it('returns an existing stopped root without reopening or resizing it', stoppedRoot);

async function queueChange(kind: string)
{
  const saved = await prepare();
  if (kind === BudgetChange.SavedGrant) {
    await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  }
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();
  let accessChecks = 0;
  async function pause()
  {
    accessChecks += 1;
    // Wait inside the append, after the history preparation outside the money queue.
    if (accessChecks === 1)
      return;
    entered.resolve();
    await release.promise;
  }
  const blocking = actor.configure({ scope: Allowance.Global, ceilingCents: 10_000, setBy: 'alice' },
    undefined, undefined, pause);
  await entered.promise;
  const original: ChildBudget['setRootAllowance'] = actor.setRootAllowance.bind(actor);
  function capture(...args: Parameters<typeof original>)
  {
    queued.resolve();
    return original(...args);
  }
  const setRootAllowanceSpy = vi.spyOn<ChildBudget, 'setRootAllowance'>(actor, 'setRootAllowance');
  setRootAllowanceSpy.mockImplementation(capture);
  const pending = allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  const pendingCheck = expect(pending);
  const refused = pendingCheck.rejects.toThrow();
  await queued.promise;
  const grant = { resourceType: Allowance.Model, resourceId: model,
    granteeKind: ChatAccess.Member, granteeId: 'alice' };
  try {
    if (kind === BudgetChange.Deadline) {
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockReturnValue(performance.now() + 2001);
    } else if (kind === BudgetChange.Membership) {
      await context.append('team-payer', 'team.member_removed',
        { teamId: ChatAccess.Payer, memberId: 'alice', removedBy: 'bob' });
    } else if (kind === BudgetChange.Grant || kind === BudgetChange.SavedGrant) {
      await context.append(grantStream('model', model), 'grant.revoked',
        { ...grant, revokedBy: 'alice' });
    } else if (kind === BudgetChange.Failure) {
      await seedSavedFailure(saved);
    } else {
      const conversationId = kind === BudgetChange.Parent
        ? saved.input.conversationId
        : saved.data.childConversationId;
      await context.append(`conversation-${conversationId}`, ChatEvent.Closed,
        { conversationId, closedBy: 'alice' }, false);
    }
    release.resolve();
    if (kind === BudgetChange.Deadline) {
      const blockingCheck = expect(blocking);
      await blockingCheck.rejects.toThrow('Budget append unavailable');
    } else {
      await blocking;
    }
    const before = await context.nats.store.head();
    await refused;
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
  } finally {
    release.resolve();
    vi.restoreAllMocks();
    if (kind === BudgetChange.Membership) {
      await context.append('team-payer', 'team.member_added',
        { teamId: ChatAccess.Payer, memberId: 'alice', addedBy: 'alice' });
    }
    if (kind === BudgetChange.Grant || kind === BudgetChange.SavedGrant) {
      await context.append(grantStream('model', model), 'grant.given',
        { ...grant, grantedBy: 'alice' });
    }
  }
}
it.each([BudgetChange.Deadline, BudgetChange.Membership, BudgetChange.Grant,
  BudgetChange.SavedGrant, BudgetChange.Failure, BudgetChange.Parent, BudgetChange.Child])(
  'refuses queued allocation after changed %s', queueChange);

async function deadlineAtAppend()
{
  const saved = await prepare();
  const now = actor.now;
  function expire()
  {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(performance.now() + 2001);
    return now();
  }
  const nowSpy = vi.spyOn(actor, 'now');
  nowSpy.mockImplementationOnce(expire);
  const before = await context.nats.store.head();
  const allocationCheck = expect(allocateChildRoot(context.options, actor,
    'alice', saved.input, 1, selected));
  await allocationCheck
    .rejects.toThrow('Authority snapshot expired');
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it('checks the original deadline again immediately before the actor append', deadlineAtAppend);
