/** @file Check whether a saved assistant pause proves which Routine budget to stop. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { routineControlSchema, routineDueSchema } from '@opencrane/events/routines';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { readRootStopEvidence } from '@opencrane/models/root-stop-evidence';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';

import { rootTotals } from '../../../../../libs/models/main/src/budgets/root-budget.ts';
import { applyRoutineStop } from '../../../src/routines/recovery/routine-stop-budget.ts';
import { RoutineRecord, RoutineExample, RefusalCase, routineFields } from '../examples.ts';
import { ActorId, MessageField } from '../../conversations/examples.ts';

const refusedEvidence = { message: /^Root stop evidence refused$/u };
const unavailableStop = { message: /^Routine budget Stop unavailable$/u };

const caseUnrelatedSettings = 'unrelated settings';
const caseMissingCause = 'missing cause';
const caseForgedCause = 'forged cause';
const caseLaterCause = 'later cause';
const caseDefinitionRevision = 'definitionRevision';
const caseScheduleRevision = 'scheduleRevision';
const caseControlRevision = 'controlRevision';
const reasonField = 'reason';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let actor: BudgetActor;
let rootId: string;
let earlier: { eventId: string; position: number };
const due = routineDueSchema.parse(getEventDefinition(RoutineRecord.Due)!.example);
const binding = { requesterId: ActorId.Alice, conversationId: 'chat', turnId: 'turn',
  threadId: 'thread', assistantId: RoutineExample.AssistantId, computerId: 'computer', generation: 1,
  payingGroupId: 'sales', allowanceCents: 1000 };
const { allowanceCents: _allowance, ...callBinding } = binding;
const call = { ...callBinding, model: 'gpt-6-luna', priceTableId, contextDigest: '0'.repeat(64) };

/** Write a saved cause under the expected member or service identity. */
async function save(type: string, subject: string, data: EventPayload, silo: string = RoutineExample.Silo)
{
  const saved: EventEnvelope = { ...event(randomUUID(), subject, type), silo, data,
    source: RoutineExample.Server, principal: { kind: MessageField.System, id: RoutineExample.Server }
  };
  if (type === RoutineRecord.Created)
    saved.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([saved]);
  return { eventId: saved.id, position: await nats.store.head(subject) };
}

/** Prepare a due Routine with its own budget and an earlier assistant setting. */
async function setup()
{
  nats = await natsFixture();
  actor = new BudgetActor(nats.store, RoutineExample.Silo);
  await actor.start(10_000, 10_000, 'sales');
  earlier = await settings();
  const created = { ...routineFields(RoutineRecord.Created), status: RoutineExample.Active };
  await save(RoutineRecord.Created, RoutineExample.RoutineStream, created);
  await save(RoutineRecord.Due, RoutineExample.RoutineStream, due);
}

/** Close the event store after each cause has been checked. */
async function cleanup()
{
  await nats?.close();
}
beforeEach(setup);
afterEach(cleanup);

/** Record an assistant settings change and return its exact stream position. */
async function settings(active = false, assistantId: string = RoutineExample.AssistantId,
  silo: string = RoutineExample.Silo)
{
  return save('assistant.settings_changed', `assistant-${assistantId}`,
    { assistantId, changedBy: 'admin', changedFields: [RoutineExample.Active], active }, silo);
}

/** Link the pause to the chosen assistant change and budget allocation. */
async function pause(cause: typeof earlier | undefined, changes: EventPayload = {})
{
  const original = routineControlSchema.parse(getEventDefinition(RoutineRecord.Paused)!.example);
  const data = { ...original, controlRevision: 2, source: 'access',
    actorId: RoutineExample.Server, reason: RoutineExample.Inactive, affectedRun: RoutineExample.Occurrence,
    cause, ...changes };
  const saved = await save(RoutineRecord.Paused, RoutineExample.RoutineStream, data);
  return { routineId: 'orders', ...saved };
}

/** Stop future spending while preserving a reservation that already exists. */
async function preservesStop()
{
  rootId = (await actor.setRootAllowance(binding)).rootId;
  const allocation = await nats.store.readEvent(await nats.store.head('budget-test'));
  const admitted = { ...routineFields('routine.run_activation_admitted'),
    admission: { eventId: allocation.event.id, position: allocation.sequence } };
  await save('routine.run_activation_admitted', RoutineExample.RoutineStream, admitted);
  const held = await actor.beginCall(call, undefined, undefined, rootId);
  await actor.uncertain(held, 'settle_timeout');
  const otherBinding = { ...binding, turnId: 'another', threadId: 'another' };
  const other = await actor.setRootAllowance(otherBinding);
  const source = await pause(await settings());
  await settings(true);
  const before = await nats.store.head();
  const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo, source, actor));
  applyRoutineStopCheck.toEqual({ status: RoutineExample.Disabled });
  const replayDisabled = expect(await applyRoutineStop(nats.store, RoutineExample.Silo, source, actor,
    { enabled: true, replay: true }));
  replayDisabled.toEqual({ status: RoutineExample.Disabled });
  assert.equal(await nats.store.head(), before);
  assert.deepEqual(await applyRoutineStop(nats.store, RoutineExample.Silo, source, actor, { enabled: true }),
    { status: RoutineExample.Confirmed });
  assert.equal(rootTotals(actor.state, rootId).heldCents, 0);
  const stopCheck = expect(actor.state.roots[0]?.stop);
  stopCheck.toMatchObject({ sourceEventId: source.eventId });
  assert.equal(actor.state.roots[1]?.stop, undefined);
  const otherCall = { ...call, turnId: 'another', threadId: 'another' };
  await actor.beginCall(otherCall, undefined, undefined, other.rootId);
  await nats.stop();
  await nats.restart();
  actor = new BudgetActor(nats.store, RoutineExample.Silo);
  await actor.start();
  const settled = { reservationId: held, permitId: held, settledCents: 1234, outcome: RoutineExample.Settled,
    resolvedBy: 'owner', evidence: [{ kind: RoutineExample.Receipt, reference: 'receipt',
      digest: '0'.repeat(64), amountCents: 1234 }] };
  const resolution = envelope(RoutineExample.Silo, `effect-${held}`, 'effect.resolved', settled);
  resolution.principal = { kind: MessageField.Human, id: 'owner' };
  await actor.settle(resolution);
  const rootTotalsCheck = expect(rootTotals(actor.state, rootId));
  rootTotalsCheck.toEqual({
    settledCents: 1234, heldCents: 0, availableCents: 0 });
  const pending = expect(actor.beginCall(call, undefined, undefined, rootId));
  await pending.rejects.toMatchObject({ reason: RoutineExample.Stopped });
  assert.deepEqual(await applyRoutineStop(nats.store, RoutineExample.Silo, source, actor, { enabled: true }),
    { status: RoutineExample.Confirmed });
  const proof = await readRootStopEvidence(nats.store, RoutineExample.RoutineStream, source.position);
  const routineCheck = expect(proof.routine);
  routineCheck.toMatchObject({ status: RoutineExample.Paused, executionAvailable: false });
  const activeRunCheck = expect(proof.routine?.activeRun);
  activeRunCheck.toEqual(due);
  const dispatchesCheck = expect(actor.state.dispatches);
  dispatchesCheck.toEqual([]);
}
it('keeps the frozen root stopped after reactivation and restart, with full late cost', preservesStop);

/** Reject a pause whose recorded cause cannot justify stopping the budget. */
async function forgedEvidence(kind: string)
{
  rootId = (await actor.setRootAllowance(binding)).rootId;
  let cause: typeof earlier | undefined = await settings();
  const changes: Record<string, string | number> = {};
  if (kind === RefusalCase.Assistant)
    cause = await settings(false, 'another');
  if (kind === RefusalCase.SiloField)
    cause = await settings(false, RoutineExample.AssistantId, 'foreign');
  if (kind === RoutineExample.Active)
    cause = await settings(true);
  if (kind === caseUnrelatedSettings) {
    cause = await save('assistant.settings_changed', 'assistant-sales-assistant',
      { assistantId: RoutineExample.AssistantId, changedBy: 'admin', changedFields: ['model'] });
  }
  if (kind === RefusalCase.TooEarly)
    cause = earlier;
  if (kind === caseMissingCause)
    cause = undefined;
  if (kind === caseForgedCause)
    cause = { eventId: 'forged', position: await nats.store.head() };
  if (kind === caseLaterCause)
    cause = { eventId: 'later', position: await nats.store.head() + 2 };
  if (kind === RoutineExample.Occurrence)
    changes['affectedRun'] = 'another';
  if (kind === caseDefinitionRevision)
    changes[kind] = 2;
  if (kind === caseScheduleRevision)
    changes[kind] = 2;
  if (kind === caseControlRevision)
    changes[kind] = 3;
  if (kind === reasonField)
    changes[kind] = 'owner_removed';
  const source = await pause(cause, changes);
  const before = await nats.store.head();
  const proof = readRootStopEvidence(nats.store, RoutineExample.RoutineStream, source.position);
  await assert.rejects(proof, refusedEvidence);
  const attemptedStop = applyRoutineStop(nats.store, RoutineExample.Silo, source, actor, { enabled: true });
  await assert.rejects(attemptedStop, unavailableStop);
  assert.equal(await nats.store.head(), before);
  await actor.beginCall(call, undefined, undefined, rootId);
}
it.each([RefusalCase.Assistant, RefusalCase.SiloField, RoutineExample.Active, caseUnrelatedSettings, caseMissingCause, caseForgedCause,
  RefusalCase.TooEarly, caseLaterCause, RoutineExample.Occurrence, caseDefinitionRevision, caseScheduleRevision, caseControlRevision, reasonField])(
  'grants no Stop from invalid assistant pause evidence: %s', forgedEvidence);

/** Keep a stop for one occurrence from affecting a different allocation. */
async function otherAllocation(field: string)
{
  const source = await pause(await settings());
  const changed = { ...binding, [field]: 'another' };
  const other = await actor.setRootAllowance(changed);
  const before = await nats.store.head();
  const attemptedStop = actor.stopRoot(other.rootId, RoutineExample.Stopped,
    RoutineExample.RoutineStream, source.position);
  await assert.rejects(attemptedStop, refusedEvidence);
  assert.equal(await nats.store.head(), before);
}
it.each(['requesterId', 'assistantId', 'payingGroupId', 'conversationId', 'turnId'])(
  'refuses an allocation with a different frozen %s', otherAllocation);
