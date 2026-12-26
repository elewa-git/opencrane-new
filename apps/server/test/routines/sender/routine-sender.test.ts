/** @file Check admission and the handoff of a Routine to the selected Computer. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { readFile } from 'node:fs/promises';

import { until } from '@opencrane/authz/testing';
import type { ManualClock } from '@opencrane/event-store/testing';
import { routineActivationSchema } from '@opencrane/events/routines';
import { rootTotals } from '@opencrane/models/root-budget';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';

import {
  routineEvent as record, stoppedRoutineBudget,
} from '../../support/routines/history/routine-event.ts';
import { holdFixtureClock } from '../../../../ops/test/support/routine-clock.ts';
import {
  conversationId, input, messageId, preparationIdentity, selection, turnId,
} from '../../support/routines/sender-identity.ts';
import { expectRoutineInput } from '../../support/routines/delivery/routine-prose.ts';
import {
  exhaustRoutineBudget, setRoutineBudgetToZero,
} from '../../support/routines/delivery/routine-spending.ts';
import {
  checkSlowPayerPublication, sendWithFixtureTime,
} from '../../support/routines/delivery/routine-sender-clock.ts';
import { pauseRoutine } from '../../../src/routines/management/routine-pause.ts';
import { retireRoutine } from '../../../src/routines/management/routine-retire.ts';
import { requestRoutineStop } from '../../../src/routines/management/routine-stop.ts';
import { createRoutineSender } from '../../../src/routines/delivery/routine-sender.ts';
import {
  nats, binding, actor, directory, preparedComputer, frameSchema, advanceWorkerTime,
  loseWorker, worker, forbidden, setup, cleanup, recordingComputer,
} from '../../support/routines/sender-fixture.ts';
import {
  admit, inspect, savedActivation, changes, sender, savedStarts, advanceWake,
} from '../../support/routines/sender-admission.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionFrame, Execution,
} from '../../conversations/examples.ts';
import { RoutineRecord, RoutineExample } from '../examples.ts';

const assistantResource = 'assistant';
const boundRefused = 'bound_refused';
const globalBudget = 'global';
/** Keep an unresolved send distinct from a confirmed start. */
const unconfirmedSend = 'unknown';
const activationAdmitted = 'routine.run_activation_admitted';
const ordersStream = 'routine-orders';
const sendAuthorised = 'routine.run_send_authorised';
const releaseAuthorised = 'routine.run_send_release_authorised';
const computerStarted = 'computer.turn_started';
const sentTurn = 'sent';
const stopWork = 'Stop';
const stopByOwner = 'owner Stop';
const pauseByOwner = 'owner Pause';
const retireByOwner = 'owner Retire';
const sendFrame = 'send';
const pendingChange = 'pending';
const startedChange = 'started';
const appliedChange = 'applied';
const appendedRecord = 'appended';
const changedCeiling = 'budget ceiling';
const changedPayer = 'payer';
const replacementComputer = 'replacement';
const salesTeam = 'sales';
const salesAssistant = 'sales-assistant';
const stopFrame = 'stop';
const routinePaused = 'routine.paused';
const installation = 'test';
const budgetStream = 'budget-test';
const computerStream = 'computer-sales-assistant';
const ordersRoutine = 'orders';
const routineOccurrence = 'occurrence';
const savedString = z.string();
const activationRefusal = { message: /Routine activation refused/u };
const senderRefusal = { message: /Routine sender unavailable/u };

type BridgeFrame = string | Buffer | Uint8Array;
type FrameSink = { send(data: BridgeFrame, options: { binary?: boolean }): void };

const proposedEvent = z.object({ type: z.string() });
beforeEach(setup);
afterEach(cleanup);

/** Use one fresh sender for the prepared Computer. */
function sendOnce(wake: Parameters<ReturnType<typeof sender>['send']>[0])
{
  const attempt = sender();
  return attempt.send(wake);
}

/** Refuse a saved activation if its allowance is no longer available. */
async function refusesStoppedWork()
{
  await actor.configure({ scope: assistantResource, scopeId: 'other-assistant',
    ceilingCents: 0, setBy: AccessRole.Admin });
  const stopId = actor.state.stops.at(-1)!.id;
  await admit();
  const estimate = { ...actor.state.limits[0]!, reason: boundRefused, attemptedBoundCents: 10_001 };
  await nats.seed([record('estimate', budgetStream, 'budget.exhausted', { reasons: [estimate] })]);
  const earlier = await savedActivation();
  await earlier.fresh();
  const data = { stopId, work: { conversationId, turnId } };
  await nats.seed([record('exhausted-work', budgetStream, 'budget.exhausted', data)]);
  const checked = await savedActivation();
  await assert.rejects(checked.fresh(), activationRefusal);
}
it('ignores a previous estimate and honours a stop that names this turn', refusesStoppedWork);

/** Reject an activation after newly reported spending exhausts the budget. */
async function rechecksReportedSpending()
{
  await admit();
  await exhaustRoutineBudget(actor, { scope: globalBudget });
  const checked = await savedActivation();
  await assert.rejects(checked.fresh(), activationRefusal);
  await actor.configure({ scope: globalBudget, ceilingCents: 100, setBy: AccessRole.Admin });
  await checked.fresh();
}
it('blocks release while reported spending exceeds the limit and retries after a raise',
  rechecksReportedSpending);

/** Require a saved activation before starting a sender. */
async function noAdmission()
{
  const before = await nats.store.head();
  await assert.rejects(inspect(), senderRefusal);
  assert.equal(await nats.store.head(), before);
}
it('missing admission cannot create an admission or a sender attempt', noAdmission);

/** Check the one admitted occurrence across simultaneous requests. */
async function exactAdmission()
{
  const admission = await admit();
  const before = await nats.store.head();
  const results = await Promise.all([inspect(), inspect()]);
  const expected = { status: unconfirmedSend, occurrenceId: routineOccurrence, conversationId,
    messageId, turnId, rootId: actor.state.roots[0]!.rootId, senderAttemptId: 'sender-attempt',
    admission: { eventId: admission.eventId, position: admission.position },
    executionAvailable: false };
  const resultsCheck = expect(results);
  resultsCheck.toEqual([expected, expected]);
  const inspectCheck = expect(await inspect());
  inspectCheck.toEqual(expected);
  assert.equal(await nats.store.head(), before);
  assert.equal(actor.state.roots.length, 1);
  const reservationsCheck = expect(actor.state.reservations);
  reservationsCheck.toEqual([]);
  assert.doesNotMatch(JSON.stringify(results), /Private|ciphertext|keyId|private-service/u);
}
it('duplicate inspections preserve distinct input and turn ids without inferring unsent',
  exactAdmission);

/** Keep another sender from using a saved admission. */
async function rejectsOtherAttempt()
{
  await admit();
  const before = await nats.store.head();
  await assert.rejects(inspect('another-attempt'), senderRefusal);
  assert.equal(await nats.store.head(), before);
}
it('a different sender attempt cannot adopt the admission', rejectsOtherAttempt);

/** Recover an admitted activation after the reply is lost. */
async function lostReply()
{
  const append = nats.store.append.bind(nats.store);
  async function loseReply(...args: Parameters<typeof append>)
  {
    await append(...args);
    return forbidden();
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(loseReply);
  await assert.rejects(admit(), activationRefusal);
  const before = await nats.store.head();
  const result = await inspect();
  await nats.stop();
  await nats.restart();
  const inspectCheck = expect(await inspect());
  inspectCheck.toEqual(result);
  assert.equal(result.status, unconfirmedSend);
  assert.equal(await nats.store.head(), before);
}
it('a lost admission reply and restart do not grant permission to redeliver', lostReply);

/** Recheck access after reading the saved activation. */
async function delayedAccessChange(kind: string)
{
  await admit();
  // Model preparation time without sleeping or starting a computer.
  advanceWorkerTime(14_000);
  await changes(kind);
  const before = await nats.store.head();
  await assert.rejects(inspect(), senderRefusal);
  assert.equal(await nats.store.head(), before);
}
it.each(['member', 'grant', 'worker', 'expiry', 'computer', routinePaused, RoutineRecord.Retired])(
  'checks current %s after a fourteen-second preparation wait', delayedAccessChange);

/** Reject a saved admission with a mismatched identity field. */
async function alteredAdmission(field: string)
{
  await admit();
  const read = nats.store.readStream.bind(nats.store);
  async function* altered(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      if (row.event.type !== activationAdmitted) {
        yield row;
        continue;
      }
      const data = routineActivationSchema.parse(row.event.data);
      yield { ...row, event: { ...row.event, data: { ...data, [field]: 'changed' } } };
    }
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(altered);
  await assert.rejects(inspect(), senderRefusal);
}
it.each(['messageId', 'turnId', 'rootId', 'senderAttemptId'])(
  'refuses a saved admission with another %s', alteredAdmission);

/** Preserve an unresolved reservation across recovery. */
async function retainsUncertainHold()
{
  await admit();
  const root = actor.state.roots[0]!;
  const call = { requesterId: ActorId.Alice, conversationId, turnId,
    assistantId: salesAssistant, payingGroupId: salesTeam, ...selection,
    model: 'gpt-6.1-sol', priceTableId, contextDigest: '0'.repeat(64) };
  const hold = await actor.beginCall(call, undefined, undefined, root.rootId);
  await actor.uncertain(hold, 'settle_timeout');
  const before = await nats.store.head();
  const inspectCheck = expect(await inspect());
  inspectCheck.toMatchObject({ status: unconfirmedSend, rootId: root.rootId });
  const checked = await savedActivation();
  await checked.fresh();
  const rootTotalsCheck = expect(rootTotals(actor.state, root.rootId));
  rootTotalsCheck.toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
  assert.equal(await nats.store.head(), before);
}
it('inspection preserves an uncertain call without consuming the allowance', retainsUncertainHold);

/** Complete history reads before beginning the short access check. */
async function historyBeforeAccess()
{
  await admit();
  const read = nats.store.readStream.bind(nats.store);
  const head = nats.store.head.bind(nats.store);
  const originalNow = performance.now.bind(performance);
  let elapsed = 0;
  let accessStarted = false;
  function delayedClock()
  {
    return originalNow() + elapsed;
  }
  async function recordHead(target?: string, deadline?: number)
  {
    if (target === undefined)
      accessStarted = true;
    assert.notEqual(target, `conversation-${conversationId}`);
    assert.notEqual(target, ordersStream);
    return head(target, deadline);
  }
  async function* delayedRead(target: string, from = 1, deadline?: number)
  {
    if ((target === `conversation-${conversationId}` || target === ordersStream) && from === 1) {
      assert.equal(accessStarted, false);
      elapsed += 3000;
    }
    yield* read(target, from, deadline);
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(delayedClock);
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(recordHead);
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(delayedRead);
  const inspectCheck = expect(await inspect());
  inspectCheck.toMatchObject({ status: unconfirmedSend, executionAvailable: false });
  assert.ok(elapsed >= 6000);
}
it('reads growing histories before fresh access without watching the conversation',
  historyBeforeAccess);

/** Allow unrelated events during the final read. */
async function unrelatedTraffic()
{
  await admit();
  const head = nats.store.head.bind(nats.store);
  let count = 0;
  async function appendActivity(target?: string, deadline?: number)
  {
    count++;
    const activity = record(`activity-${count}`, 'conversation-other', SharedEvent.TurnStarted,
      { conversationId: RoutineExample.Other, turnId: `other-turn-${count}`, assistantId: salesAssistant });
    await nats.seed([activity]);
    return head(target, deadline);
  }
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(appendActivity);
  const inspectCheck = expect(await inspect());
  inspectCheck.toMatchObject({ status: unconfirmedSend, executionAvailable: false });
  assert.ok(count > 1);
}
it('sustained unrelated activity does not prevent inspection', unrelatedTraffic);

/** Require a current account confirmation before delivery. */
async function missingCompanyConfirmation()
{
  function confirmCredentialUse(_authorisedVersion: string)
  {
    return Promise.resolve('1');
  }
  const options = { enabled: true, configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1', confirmCredentialUse };
  const authority = createRoutineSender(options, nats.store, worker(),
    input, selection, 'sender-attempt');
  const append = vi.spyOn(nats.store, 'append');
  const sendCheck = expect(await authority.send(preparedComputer.wake));
  sendCheck.toEqual({ status: unconfirmedSend });
  function isSendAuthorisationAppend(call: typeof append.mock.calls[number])
  {
    const proposed = proposedEvent.safeParse(call[0].event);
    return proposed.success && proposed.data.type === sendAuthorised;
  }
  assert.equal(append.mock.calls.some(isSendAuthorisationAppend), false);
  const rows = await history(nats.store, ordersStream, installation);
  function isAuthorisation(row: typeof rows[number])
  {
    return row.event.type === sendAuthorised;
  }
  const filterCheck = expect(rows.filter(isAuthorisation));
  filterCheck.toEqual([]);
  assert.equal(preparedComputer.sends, 0);
  append.mockRestore();
}
it('refuses an enabled direct sender without company confirmation',
  missingCompanyConfirmation);

/** Reject a credential with no way to recheck it at use time. */
async function missingCredentialUseCheck()
{
  function confirmCompany()
  {
    return Promise.resolve();
  }
  const options = { enabled: true, confirmCompany, configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1' };
  const authority = createRoutineSender(options, nats.store, worker(), input,
    selection, 'sender-attempt');
  const sendCheck = expect(await authority.send(preparedComputer.wake));
  sendCheck.toEqual({ status: unconfirmedSend });
  const rows = await history(nats.store, ordersStream, installation);
  function isAuthorisation(row: typeof rows[number])
  {
    return row.event.type === sendAuthorised;
  }
  const filterCheck = expect(rows.filter(isAuthorisation));
  filterCheck.toEqual([]);
  assert.equal(preparedComputer.sends, 0);
}
it('refuses a direct sender without a credential-use check before authorisation',
  missingCredentialUseCheck);

/** Check the credential again after the release is saved. */
async function refusesCredentialVersionChangedBeforeReleaseReply()
{
  function confirmCompany()
  {
    return Promise.resolve();
  }
  function confirmCredentialUse(_authorisedVersion: string)
  {
    return Promise.resolve('1');
  }
  const options = { enabled: true, confirmCompany,
    configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
    confirmCredentialUse };
  const authority = createRoutineSender(options, nats.store, worker(), input,
    selection, 'sender-attempt');
  const append = nats.store.append.bind(nats.store);
  let releaseReplyDelayed = false;
  async function changeVersionBeforeReply(...supplied: Parameters<typeof append>)
  {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === releaseAuthorised) {
      options.custodyRecordVersion = '2';
      releaseReplyDelayed = true;
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changeVersionBeforeReply);
  const sendCheck = expect(await authority.send(preparedComputer.wake));
  sendCheck.toEqual({ status: unconfirmedSend });
  assert.equal(releaseReplyDelayed, true);
  assert.equal(preparedComputer.sends, 0);
}
it('does not send after the credential version changes before the release reply',
  refusesCredentialVersionChangedBeforeReleaseReply);

/** Start a single turn when two workers try to send the same occurrence. */
async function handsOffOnce()
{
  const authority = sender();
  const computer = await recordingComputer();
  const root = actor.state.roots[0]!;
  const budgetPosition = await nats.store.head(budgetStream);
  const head = nats.store.head.bind(nats.store);
  let activity = 0;
  let startAppends = 0;
  let conflicted = false;
  const append = nats.store.append.bind(nats.store);
  async function trackStart(...args: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(args[0].event);
    if (proposed.type === computerStarted)
      startAppends++;
    return append(...args);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(trackStart);
  async function unrelated(target?: string, deadline?: number)
  {
    // Keep traffic flowing through preparation, then force one publication conflict.
    if (startAppends > 0 && (target === undefined || conflicted))
      return head(target, deadline);
    if (startAppends === 0 && activity >= 4)
      return head(target, deadline);
    if (startAppends > 0)
      conflicted = true;
    activity++;
    await nats.seed([record(`busy-${activity}`, 'conversation-other', SharedEvent.TurnStarted,
      { conversationId: RoutineExample.Other, turnId: `other-${activity}`, assistantId: salesAssistant })]);
    return head(target, deadline);
  }
  async function wake()
  {
    advanceWake();
    // Hold fixture time after the long wake so slow scheduling cannot end the send window.
    const afterWake = performance.now();
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(afterWake);
    const headSpy = vi.spyOn(nats.store, 'head');
    headSpy.mockImplementation(unrelated);
    return computer.wake();
  }
  try {
    const results = await Promise.all([authority.send(wake), sendOnce(wake)]);
    const sends = expect(results);
    sends.toContainEqual({ status: sentTurn });
    await until(computer.executed);
    const starts = await savedStarts();
    assert.equal(starts.length, 1);
    const dataCheck = expect(starts[0]!.event.data);
    dataCheck.toMatchObject({ turnId, messageId,
      rootId: actor.state.roots[0]!.rootId, threadId: selection.threadId });
    assert.equal(await readFile(`${directory}/journal.executions`, 'utf8'), `${turnId}\n`);
    const sendCheck = expect(await authority.send(computer.wake));
    sendCheck.toEqual({ status: unconfirmedSend });
    await computer.restart();
    const senderCheck = expect(await sendOnce(computer.wake));
    senderCheck.toEqual({ status: unconfirmedSend });
    assert.equal(computer.starts, 1);
    assert.equal(computer.nativeStarts, 1);
    assert.equal(computer.sends, 1);
    assert.equal((await savedStarts()).length, 1);
    assert.equal(actor.state.roots.length, 1);
    assert.ok(activity > 2);
    assert.equal(startAppends, 2);
    assert.equal(await nats.store.head(budgetStream), budgetPosition);
    const reservationsCheck = expect(actor.state.reservations);
    reservationsCheck.toEqual([]);
    const rootTotalsCheck = expect(rootTotals(actor.state, root.rootId));
    rootTotalsCheck.toEqual({
      settledCents: 0, heldCents: 0, availableCents: 1000 });
    const rows = await history(nats.store, `conversation-${conversationId}`, installation);
    expectRoutineInput(rows);
  } finally { await computer.close(); }
}
it('hands an admitted routine to the real bridge and journal once with distinct ids', handsOffOnce);

/** Recheck all access conditions after waking the Computer. */
async function refusesAfterWake(kind: string)
{
  const authority = sender();
  const computer = await recordingComputer();
  let wakes = 0;
  async function wake()
  {
    wakes++;
    advanceWake();
    if (kind === stopWork) {
      const root = actor.state.roots[0]!;
      const subject = `conversation-${conversationId}`;
      await nats.seed([record(stopFrame, subject, 'agent.turn_stop_requested',
        { conversationId, turnId, requestedBy: ActorId.Alice })]);
      const position = await nats.store.head(subject);
      await actor.stopRoot(root.rootId, 'requester_stop', subject, position);
    } else if (kind === stopByOwner) {
      const request = { ...input, changeId: 'orders:stop-1',
        expectedPosition: await nats.store.head(ordersStream),
        expectedDefinitionRevision: 1, expectedScheduleRevision: 1, expectedControlRevision: 1 };
      await requestRoutineStop(nats.store, binding, ActorId.Alice, request);
    } else if (kind === pauseByOwner || kind === retireByOwner) {
      const request = { routineId: ordersRoutine, changeId: 'orders:control-1',
        expectedPosition: await nats.store.head(ordersStream),
        expectedDefinitionRevision: 1, expectedScheduleRevision: 1, expectedControlRevision: 1 };
      const command = kind === pauseByOwner ? pauseRoutine : retireRoutine;
      await command(nats.store, binding, ActorId.Alice, request);
      assert.equal(actor.state.roots[0]!.stop, undefined);
    } else {
      await changes(kind);
    }
    return computer.wake();
  }
  try {
    const sendCheck = expect(await authority.send(wake));
    sendCheck.toEqual({ status: unconfirmedSend });
    assert.equal(wakes, 1);
    assert.equal(computer.sends, 0);
    assert.equal(computer.starts, 0);
    const savedStartsCheck = expect(await savedStarts());
    savedStartsCheck.toEqual([]);
    const sendCheckAgain = expect(await authority.send(computer.wake));
    sendCheckAgain.toEqual({ status: unconfirmedSend });
  } finally { await computer.close(); }
}
it.each(['member', 'grant', 'expiry', routinePaused, 'computer', stopWork, stopByOwner,
  pauseByOwner, retireByOwner])(
  'sends nothing after fourteen-second wake and %s', refusesAfterWake);

/** Leave disabled and replay attempts without side effects. */
async function inert(enabled: boolean, replay: boolean)
{
  const before = await nats.store.head();
  const wake = vi.fn(forbidden);
  const authority = enabled ? sender(enabled, replay)
    : createRoutineSender({}, nats.store, worker(), input, selection, 'sender-attempt');
  const sendCheck = expect(await authority.send(wake));
  sendCheck.toEqual({ status: unconfirmedSend });
  const wakeCheck = expect(wake);
  wakeCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), before);
}
it.each([[false, false], [true, true]])('does not wake or send enabled=%s replay=%s', inert);

/** Recover without sending twice after an interrupted handoff. */
async function losesReply(stage: string)
{
  const computer = await recordingComputer();
  const authority = sender();
  function currentAuthority()
  {
    return authority;
  }
  const append = nats.store.append.bind(nats.store);
  let lost = false;
  async function loseStart(...args: Parameters<typeof append>)
  {
    const result = await append(...args);
    const proposed = proposedEvent.parse(args[0].event);
    if (!lost && proposed.type === stage) {
      assert.equal(result.status, appendedRecord);
      lost = true;
      forbidden();
    }
    return result;
  }
  async function wake()
  {
    const link = await computer.wake();
    if (stage === sendFrame) {
      const send = link.socket.send.bind(link.socket);
      function loseSend(bytes: BridgeFrame)
      {
        const text = savedString.parse(bytes);
        const frame = frameSchema.parse(JSON.parse(text));
        assert.equal(frame['type'], SessionFrame.Turn);
        send(bytes);
        lost = true;
        forbidden();
      }
      const outgoing = vi.spyOn<FrameSink, 'send'>(link.socket, 'send');
      outgoing.mockImplementationOnce(loseSend);
    }
    return link;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(loseStart);
  try {
    await sendWithFixtureTime(currentAuthority, wake);
    function replyLost()
    {
      return lost;
    }
    await until(replyLost);
    if (stage === sendFrame) {
      function refused()
      {
        return computer.closedSessions === 1;
      }
      await until(refused);
      assert.equal(computer.starts, 0);
    }
    const sendCheck = expect(await authority.send(computer.wake));
    sendCheck.toEqual({ status: unconfirmedSend });
    await computer.restart();
    const senderCheck = expect(await sendOnce(computer.wake));
    senderCheck.toEqual({ status: unconfirmedSend });
    assert.ok(computer.starts <= 1);
    assert.equal(computer.sends, stage === activationAdmitted ? 0 : 1);
    assert.ok((await savedStarts()).length <= 1);
    assert.equal(actor.state.roots.length, 1);
  } finally { await computer.close(); }
}
it.each([activationAdmitted, sendFrame, computerStarted])(
  'never redelivers after losing %s reply', losesReply);

/** Reject a changed identity on the saved Computer start. */
async function refusesChangedStart(field: string)
{
  const authority = sender();
  const computer = await recordingComputer();
  const link = await computer.wake();
  const send = link.socket.send.bind(link.socket);
  function alter(bytes: BridgeFrame)
  {
    const text = savedString.parse(bytes);
    const frame = frameSchema.parse(JSON.parse(text));
    assert.equal(frame['type'], SessionFrame.Turn);
    frame[field] = 'different';
    send(JSON.stringify(frame));
  }
  const outgoing = vi.spyOn<FrameSink, 'send'>(link.socket, 'send');
  outgoing.mockImplementationOnce(alter);
  function closed()
  {
    return link.socket.readyState === link.socket.CLOSED || computer.closedSessions > 0;
  }
  const monotonicClock = holdFixtureClock();
  try {
    await authority.send(computer.wake);
    await until(closed);
    const savedStartsCheck = expect(await savedStarts());
    savedStartsCheck.toEqual([]);
    assert.equal(computer.starts, 0);
  } finally {
    monotonicClock.mockRestore();
    await computer.close();
  }
}
it.each(['messageId', 'id', 'rootId', 'senderAttemptId', 'threadId',
  'conversationId', 'assistantId', 'requesterId'])(
  'refuses changed %s through real report admission', refusesChangedStart);

/** Lose ownership while the Computer start is being recorded. */
async function changesAtStartAppend()
{
  const authority = sender();
  const computer = await recordingComputer();
  const append = nats.store.append.bind(nats.store);
  let attempted = false;
  async function loseOwnership(...args: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(args[0].event);
    if (proposed.type === computerStarted) {
      attempted = true;
      loseWorker();
    }
    return append(...args);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(loseOwnership);
  function reachedAppend()
  {
    return attempted;
  }
  try {
    await authority.send(computer.wake);
    await until(reachedAppend);
    const link = await computer.wake();
    await link.settled();
    const savedStartsCheck = expect(await savedStarts());
    savedStartsCheck.toEqual([]);
    assert.equal(computer.starts, 0);
  } finally { await computer.close(); }
}
it('rechecks live authority inside the computer start append', changesAtStartAppend);

/** Reject a bridge that belongs to another Computer. */
async function wrongComputerLink()
{
  const computer = await recordingComputer('other-computer');
  try {
    const senderCheck = expect(await sendOnce(computer.wake));
    senderCheck.toEqual({ status: unconfirmedSend });
    assert.equal(computer.sends, 0);
    const savedStartsCheck = expect(await savedStarts());
    savedStartsCheck.toEqual([]);
  } finally { await computer.close(); }
}
it('keeps routine instructions off a connection for another computer', wrongComputerLink);

type RoutineChange = { status: typeof pendingChange | typeof startedChange | typeof appliedChange };

/** Require a real attempt and verify that the Computer did not execute it. */
async function expectRefusedStart(computer: typeof preparedComputer, change: RoutineChange)
{
  const wake = vi.fn(computer.wake);
  const result = await sendWithFixtureTime(sender, wake);
  const resultCheck = expect(result);
  resultCheck.toEqual({ status: unconfirmedSend });
  const attemptedWake = expect(wake, 'The sender must reach the computer');
  attemptedWake.toHaveBeenCalledTimes(1);
  // An early refusal can leave the prepared session open without sending a turn.
  assert.equal(computer.sends, 1, 'The sender must send one turn to the bridge');
  assert.equal(change.status, appliedChange, 'The change must take effect at the computer start');
  const link = await computer.wake();
  function completed()
  {
    return computer.starts > 0 || computer.closedSessions > 0 ||
      link.socket.readyState === link.socket.CLOSED;
  }
  await until(completed);
  assert.equal(computer.starts, 0);
  assert.equal(link.socket.readyState, link.socket.OPEN);
}

/** Change access during the Computer start and wait for refusal. */
async function refusesLateChangeWithDelay(kind: string, publicationClock?: ManualClock)
{
  const computer = await recordingComputer();
  const append = nats.store.append.bind(nats.store);
  const change: RoutineChange = { status: pendingChange };
  async function changed(...args: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(args[0].event);
    if (publicationClock && proposed.type === computerStarted) {
      publicationClock.advance(2100);
    }
    const result = await append(...args);
    if (change.status === pendingChange && proposed.type === computerStarted &&
        result.status === appendedRecord) {
      change.status = startedChange;
      if (kind === stopWork) {
        const stopped = stoppedRoutineBudget(actor.state.roots[0]!.rootId);
        await nats.seed([stopped]);
      } else if (kind === changedCeiling) {
        await setRoutineBudgetToZero(actor);
      } else if (kind === changedPayer) {
        const removed = { teamId: salesTeam, memberId: ActorId.Alice, removedBy: AccessRole.Admin };
        const removal = record('late-payer', 'team-sales', 'team.member_removed', removed);
        await nats.seed([removal]);
      } else {
        await changes(kind);
      }
      change.status = appliedChange;
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changed);
  try {
    await expectRefusedStart(computer, change);
    assert.equal((await savedStarts()).length, 1);
  } finally {
    await computer.close();
  }
}

/** Check the requested change during publication. */
async function refusesLateChange(kind: string)
{
  await refusesLateChangeWithDelay(kind);
}
it.each([stopWork, changedCeiling, 'grant', changedPayer, 'worker', routinePaused, 'member',
  'computer'])(
  'refuses late %s after saving the start and before releasing credentials', refusesLateChange);

/** Recheck the payer after a slow start. */
async function refusesLatePayerAfterSlowPublication()
{
  await checkSlowPayerPublication(refusesLateChangeWithDelay);
}
it('reaches the late payer refusal after a slow start publication',
  refusesLatePayerAfterSlowPublication);

/** Ignore another thread starting on the same Computer. */
async function acceptsOtherThread()
{
  const computer = await recordingComputer();
  const append = nats.store.append.bind(nats.store);
  let injected = false;
  async function changed(...args: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(args[0].event);
    if (!injected && proposed.type === computerStarted) {
      injected = true;
      const otherStart = { assistantId: salesAssistant, computerId: 'computer',
        conversationId: 'another-chat', turnId: 'another-turn', threadId: 'another-thread',
        requesterId: ActorId.Alice, task: 'chat_turn', executionMode: Execution.Restricted };
      const started = record('other-start', computerStream,
        computerStarted, otherStart);
      await nats.seed([started]);
    }
    return append(...args);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changed);
  try {
    await sendWithFixtureTime(sender, computer.wake);
    const link = await computer.wake();
    function completed()
    {
      return computer.starts > 0 || link.socket.readyState === link.socket.CLOSED;
    }
    await until(completed);
    assert.equal(injected, true);
    assert.equal(computer.starts, 1);
    assert.equal((await savedStarts()).length, 2);
  } finally {
    await computer.close();
  }
}
it('retries an unsaved start after another computer thread advances its stream', acceptsOtherThread);

/** Check the selected Computer and thread at the final append. */
async function refusesRelevantComputerChange(kind: string)
{
  const computer = await recordingComputer();
  const append = nats.store.append.bind(nats.store);
  const change: RoutineChange = { status: pendingChange };
  async function changeBeforeAppend(...args: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(args[0].event);
    if (change.status === pendingChange && proposed.type === computerStarted) {
      change.status = startedChange;
      if (kind === replacementComputer) {
        await changes('computer');
      } else {
        const competingStart = { assistantId: salesAssistant, computerId: 'computer',
          conversationId, turnId: 'competing-turn', threadId: selection.threadId,
          requesterId: ActorId.Alice, task: 'chat_turn', executionMode: Execution.Restricted };
        const competing = record('competing-start', computerStream,
          computerStarted, competingStart);
        await nats.seed([competing]);
      }
      change.status = appliedChange;
    }
    return append(...args);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changeBeforeAppend);
  try {
    await expectRefusedStart(computer, change);
    const starts = await savedStarts();
    for (const start of starts) {
      const dataCheck = expect(start.event.data);
      dataCheck.not.toMatchObject({ turnId });
    }
  } finally {
    await computer.close();
  }
}
it.each([replacementComputer, 'selected thread'])(
  'refuses %s activity while saving the computer start', refusesRelevantComputerChange);

/** Keep the same native session for this worker. */
async function keepsNativeSession()
{
  const computer = preparedComputer;
  const link = await computer.wake();
  const second = await link.prepareRoutineThread(preparationIdentity('other-turn'));
  assert.equal(second, 'native-thread-2');
  assert.equal(selection.threadId, 'native-thread-1');
  const result = await sendWithFixtureTime(sender, computer.wake);
  const resultCheck = expect(result);
  resultCheck.toEqual({ status: sentTurn });
  await until(computer.executed);
  assert.equal(computer.nativeStarts, 2);
  const executedThreadsCheck = expect(computer.executedThreads);
  executedThreadsCheck.toEqual(['native-thread-1']);
  const responseCheck = expect(actor.state.roots[0]);
  responseCheck.toMatchObject({ threadId: 'native-thread-1' });
  assert.equal((await savedStarts()).length, 1);
}
it('retains the first native session when another start returns a distinct id', keepsNativeSession);

/** Do not prepare the same native thread twice. */
async function refusesSecondPreparation()
{
  const link = await preparedComputer.wake();
  let refusal: Error | undefined;
  function rememberRefusal(error: Error)
  {
    refusal = error;
  }
  const preparation = link.prepareRoutineThread(preparationIdentity());
  const settled = preparation.catch(rememberRefusal);
  function promptlyRefused()
  {
    const refusalCheck = expect(refusal);
    refusalCheck.toEqual(new Error('Routine thread unavailable'));
  }
  await vi.waitFor(promptlyRefused);
  await settled;
  assert.equal(link.socket.readyState, link.socket.OPEN);
  assert.equal(preparedComputer.nativeStarts, 1);
  assert.equal(preparedComputer.starts, 0);
  function released()
  {
    return preparedComputer.closedSessions === 1;
  }
  await until(released);
}
it('refuses a second preparation for the same turn and closes its private session',
  refusesSecondPreparation);

/** Reject a preparation whose deadline has passed. */
async function refusesExpiredPreparation()
{
  const clock = Date.now();
  function expired()
  {
    return clock + 61_000;
  }
  const dateClock = vi.spyOn(Date, 'now');
  dateClock.mockImplementation(expired);
  const link = await preparedComputer.wake();
  await sendOnce(preparedComputer.wake);
  function finished()
  {
    return link.socket.readyState === link.socket.CLOSED || preparedComputer.closedSessions === 1;
  }
  await until(finished);
  assert.equal(preparedComputer.starts, 0);
  assert.equal(preparedComputer.nativeStarts, 1);
}
it('refuses delivery after the empty private session expires', refusesExpiredPreparation);
