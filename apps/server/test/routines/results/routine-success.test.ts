/** @file Check which tool receipt, settlement and saved result allow a Routine to finish. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { event, lostReplyStore } from '@opencrane/event-store/testing';
import { foldRoutineHistory } from '@opencrane/authz/routines';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

import { shortDuplicateWindowFixture, waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import { finishRoutine } from '../../../src/routines/recovery/routine-finish.ts';
import { RoutineRecord, RoutineExample, routineFields } from '../examples.ts';
import { ActorId, Execution, MessageField } from '../../conversations/examples.ts';

const refusedFinish = { message: /^Routine finish refused$/u };

const companyOwner = 'company';
const completedToolEvent = 'agent.tool_call_finished';
const agentActor = 'agent';
const permitCall = 'allow';
const approvalUsed = 'approval_used';
const receivedReply = 'responded';
const completedCall = 'completed';
const successfulRun = 'succeeded';
const uncertainReply = 'outcome_unknown';
const policyGrant = 'policy_allow';

const createdExample = routineFields(RoutineRecord.Created);
const created = { ...event('created', RoutineExample.RoutineStream, RoutineRecord.Created),
  commandId: 'created', source: RoutineExample.Server,
  principal: { kind: MessageField.Human, id: ActorId.Alice },
  data: { ...createdExample, status: RoutineExample.Active } };
const due = { ...created, id: 'due', commandId: 'due', type: RoutineRecord.Due,
  principal: { kind: MessageField.System, id: RoutineExample.Server },
  data: getEventDefinition(RoutineRecord.Due)!.example };
const run = foldRoutine(foldRoutine(undefined, created), due).activeRun!;
const root = { rootId: run.rootId, conversationId: run.conversationId, turnId: run.turnId,
  threadId: 'private-thread', requesterId: run.definition.ownerId,
  assistantId: run.definition.assistantId, payingGroupId: run.definition.payingGroupId,
  computerId: 'computer', generation: 1, allowanceCents: 1000 };
const computerSubject = `computer-${root.assistantId}`;
const call = { conversationId: run.conversationId, turnId: run.turnId,
  callId: 'call-1', serverId: 'company-server', toolName: 'read' };
const requestId = '00000000-0000-4000-8000-000000000011';
const release = {
  requestId, permitId: 'permit-1', connectionId: run.definition.connectionId,
  profileId: run.definition.profileId, leaseId: 'lease-1', generation: 1,
  purpose: 'tool_call', userId: run.definition.ownerId, ownerId: run.definition.ownerId,
  ownerKind: companyOwner, assistantId: root.assistantId, computerId: root.computerId,
  computerGeneration: 1, conversationId: root.conversationId, turnId: root.turnId,
  threadId: root.threadId, serverId: call.serverId, toolName: call.toolName,
  profileRevision: run.definition.profileRevision, selectionRevision: 1, policyRevision: 1,
  argumentsDigest: 'a'.repeat(64), scopeDigest: 'b'.repeat(64), accountDigest: 'c'.repeat(64),
  issuedAt: 1_800_000_000_000, expiresAt: 1_800_000_030_000,
  routineId: run.routineId, occurrenceId: run.occurrenceId,
  companyAccountId: run.definition.companyAccountId,
  payingGroupId: root.payingGroupId, connectionRevision: run.definition.connectionRevision,
  schemaDigest: 'd'.repeat(64), toolRevision: 'e'.repeat(64),
  approvalId: 'f'.repeat(64), rootId: root.rootId, destinationDigest: '0'.repeat(64),
};
let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;
let actor: BudgetActor;
let reservationId: string;
let serial: number;
let terminalEvidence: { eventId: string; position: number };
let resultReference: { eventId: string; position: number };

/** Build a server event with the supplied subject and principal. */
function record(subject: string, type: string, data: EventPayload): EventEnvelope
{
  const id = `success-${++serial}`;
  let source: EventEnvelope['source'] = RoutineExample.Server;
  let principal: EventEnvelope['principal'] = { kind: MessageField.System, id: RoutineExample.Server };
  if (type.startsWith('computer.'))
    principal = { kind: MessageField.System, id: 'turn-lifecycle' };
  if (type.startsWith('budget.') || type.startsWith('decision.') ||
      type === RoutineRecord.Dispatch) {
    source = 'models';
    principal = { kind: MessageField.System, id: 'models' };
  }
  if (type === completedToolEvent) {
    source = 'computer-bridge';
    principal = { kind: agentActor, id: root.assistantId };
  }
  return { ...event(id, subject, type), commandId: id, source, principal, data };
}

/** Seed an event and return the exact reference used by the next check. */
async function save(subject: string, type: string, data: EventPayload,
  correlation: EventEnvelope['correlation'] = {})
{
  const saved = record(subject, type, data);
  saved.correlation = correlation;
  await nats.seed([saved]);
  return { eventId: saved.id, position: await nats.store.head(subject) };
}

/** Start a dedicated event store and budget writer for the scheduled turn. */
async function setup()
{
  serial = 0;
  nats = await shortDuplicateWindowFixture();
  await nats.seed([created, due]);
  actor = new BudgetActor(nats.store, RoutineExample.Silo);
  terminalEvidence = { eventId: 'missing', position: 1 };
  resultReference = { eventId: 'missing', position: 1 };
}

/** Restore test doubles and release the temporary event store. */
async function cleanup()
{
  vi.restoreAllMocks();
  await nats?.close();
}
beforeEach(setup);
afterEach(cleanup);
type EvidenceChange = {
  release?: Partial<typeof release>;
  outcome?: string;
  settled?: boolean;
  stop?: boolean;
  closed?: boolean;
  reason?: string;
  approvalCorrelation?: string;
};

/** Prepare the verified tool response and alter just the part under test. */
async function evidence(changes: EvidenceChange = {})
{
  await save('budget-test', 'budget.root_allowance_set', root);
  await actor.start(10_000, 10_000);
  await save(computerSubject, 'computer.ready', { assistantId: root.assistantId,
    computerId: root.computerId, generation: 1 });
  const started = { ...root, task: 'chat_turn', messageId: run.messageId,
    executionMode: Execution.Restricted };
  const { allowanceCents: _allowance, generation: _generation, ...start } = started;
  await save(computerSubject, 'computer.turn_started', start);
  const boundRelease = { ...release, ...changes.release };
  await save(`decision-${requestId}`, 'decision.recorded', {
    ...call, requestId, requesterId: root.requesterId, assistantId: root.assistantId,
    permitId: release.permitId, route: 'mcp', outcome: permitCall,
    reason: changes.reason ?? approvalUsed,
    contextDigest: '1'.repeat(64), release: boundRelease },
  { approval: changes.approvalCorrelation ?? release.approvalId });
  await save(`decision-${requestId}`, RoutineRecord.Dispatch, {
    ...call, requestId, logicalRequestId: '2'.repeat(64),
    startedAt: '2026-10-09T00:00:00.000Z', durationMs: 3,
    outcome: changes.outcome ?? receivedReply, evidence: 'response_received' });
  resultReference = await save(`conversation-${run.conversationId}`,
    completedToolEvent, { ...call, status: completedCall });
  const modelCall = { model: 'gpt-6-luna', priceTableId, requestId: 'model-request',
    computerId: root.computerId, generation: root.generation,
    requesterId: root.requesterId, assistantId: root.assistantId,
    conversationId: root.conversationId, turnId: root.turnId, threadId: root.threadId,
    payingGroupId: root.payingGroupId, contextDigest: '1'.repeat(64) };
  reservationId = await actor.beginCall(modelCall, undefined, undefined, root.rootId);
  if (changes.settled !== false) {
    await settle(260);
  }
  if (changes.stop) {
    await save('budget-test', 'budget.root_stopped', { rootId: root.rootId,
      reason: RoutineExample.Stopped, sourceSubject: RoutineExample.RoutineStream, sourcePosition: 3,
      sourceEventId: 'stop' });
  }
  if (changes.closed !== false) {
    const { executionMode: _mode, ...identity } = start;
    terminalEvidence = await save(computerSubject, 'computer.turn_closed', {
      ...identity, status: completedCall, nativeTermination: 'turn_completed' });
    if (!changes.stop) {
      await actor.stopRoot(root.rootId, 'turn_ended', computerSubject,
        terminalEvidence.position);
    }
  }
}

/** Settle the model reservation against the recorded provider receipt. */
async function settle(settledCents: number)
{
  const resolution = envelope(RoutineExample.Silo, `effect-${reservationId}`, 'effect.resolved', {
    reservationId, permitId: reservationId, settledCents, outcome: RoutineExample.Settled,
    resolvedBy: 'owner', evidence: [{ kind: RoutineExample.Receipt, reference: 'receipt',
      digest: '0'.repeat(64), amountCents: settledCents }],
  });
  resolution.principal = { kind: MessageField.Human, id: 'owner' };
  await actor.settle(resolution);
}

/** Ask the recovery operation to save the result for the current occurrence. */
function finish(store = nats.store)
{
  const input = { routineId: 'orders', occurrenceId: run.occurrenceId, terminalEvidence,
    successEvidence: { requestId, resultReference, reservationId } };
  return finishRoutine(store, RoutineExample.Silo, input, { enabled: true });
}

/** Rebuild the routine from saved history and check access against the same events. */
async function folded()
{
  let state: RoutineState | undefined;
  const completed = new Map<string, NonNullable<RoutineState['activeRun']>>();
  for (const row of await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo)) {
    state = foldRoutineHistory(state, row.event, completed);
  }
  return state!;
}

/** Recover the first result after a lost reply, duplicate expiry and restart. */
async function successfulFinish()
{
  await evidence();
  const lost = await lostReplyStore(nats.connection);
  lost.loseNextReply();
  const first = await finish(lost.store);
  const finishCheck = expect(await finish());
  finishCheck.toEqual(first);
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const afterRestart = expect(await finish());
  afterRestart.toEqual(first);
  const rows = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);

  /** Count terminal events separately from changes to the active run. */
  function isFinish(row: typeof rows[number])
  {
    return row.event.type === RoutineRecord.Finished;
  }
  assert.equal(rows.filter(isFinish).length, 1);
  const responseCheck = expect((await folded()).lastRun);
  responseCheck.toMatchObject({ outcome: successfulRun,
    resultReference, terminalEvidence, settledCents: 260, heldCents: 0 });
  assert.equal((await folded()).activeRun, null);
}
it('saves one successful result after confirmed company response and settlement',
  successfulFinish, 20_000);

/** Keep the occupied slot when the result or settlement cannot be verified. */
async function refusesUnproven(changes: Parameters<typeof evidence>[0])
{
  await evidence(changes);
  const before = await nats.store.head();
  await assert.rejects(finish(), refusedFinish);
  assert.equal(await nats.store.head(), before);
  assert.notEqual((await folded()).activeRun, null);
}
it.each([{ settled: false }, { closed: false }, { outcome: uncertainReply },
  { stop: true }, { reason: policyGrant }, { approvalCorrelation: 'foreign' },
  { release: { companyAccountId: 'foreign' } },
  { release: { ownerId: 'foreign' } }, { release: { rootId: 'foreign' } },
  { release: { turnId: 'foreign' } }, { release: { profileRevision: 2 } }])(
  'keeps the slot when success proof is incomplete: %j', refusesUnproven);

/** Allow completion only after the missing settlement arrives. */
async function lateSettlement()
{
  await evidence({ settled: false });
  await assert.rejects(finish(), refusedFinish);
  await settle(900);
  await finish();
  const responseCheck = expect((await folded()).lastRun);
  responseCheck.toMatchObject({ outcome: successfulRun,
    heldCents: 0, settledCents: 900 });
}
it('waits for late settlement and records the full actual overrun', lateSettlement);

/** Reject success if the settlement changes after verification. */
async function correctedSettlementDuringPublication()
{
  await evidence();
  const append = nats.store.append.bind(nats.store);

  /** Change the settlement immediately before saving the result. */
  async function correctAfterCheck(command: AppendCommand)
  {

    /** Change the verified settlement while the run is about to finish. */
    async function checkThenCorrect()
    {
      await command.checkAccess!();
      await settle(500);
    }
    return append({ ...command, checkAccess: checkThenCorrect });
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(correctAfterCheck);
  const before = await nats.store.head(RoutineExample.RoutineStream);
  await assert.rejects(finish(), refusedFinish);
  assert.equal(await nats.store.head(RoutineExample.RoutineStream), before);
  assert.notEqual((await folded()).activeRun, null);
}
it('refuses a larger settlement saved during the final publication check',
  correctedSettlementDuringPublication);

/** Keep an unrelated payment from interrupting completion. */
async function unrelatedSettlementDuringPublication()
{
  await evidence();
  const append = nats.store.append.bind(nats.store);

  /** Send a different reservation to the budget writer during completion. */
  async function settleNeighbourAfterCheck(command: AppendCommand)
  {

    /** Verify the neighbouring reservation stays separate from this run. */
    async function checkThenSettleNeighbour()
    {
      await command.checkAccess!();
      await save('budget-test', 'budget.settled', {
        reservationId: 'neighbour-hold', permitId: 'neighbour-hold', settledCents: 42,
      });
    }
    return append({ ...command, checkAccess: checkThenSettleNeighbour });
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(settleNeighbourAfterCheck);
  const confirmation = expect(await finish());
  confirmation.toMatchObject({ status: RoutineExample.Confirmed });
  const responseCheck = expect((await folded()).lastRun);
  responseCheck.toMatchObject({ outcome: successfulRun,
    heldCents: 0, settledCents: 260 });
}
it('ignores a different reservation settling during publication',
  unrelatedSettlementDuringPublication);
