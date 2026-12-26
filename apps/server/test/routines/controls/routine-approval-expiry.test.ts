/** @file Check approval expiry, concurrent decisions and retries for a scheduled tool call. */

import assert from 'node:assert/strict';
import { z } from 'zod';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { savedEventFields } from '@opencrane/events-envelope/testing';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { readApproval } from '@opencrane/models/approvals';

import { expireRoutineApproval } from '../../../src/routines/restrictions/routine-approval-expiry.ts';
import { expiryFixture } from '../../support/routine-expiry.ts';
import { waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import { RoutineRecord, RoutineExample, RefusalCase } from '../examples.ts';
import { MessageField } from '../../conversations/examples.ts';

const refusedExpiry = { message: /^Routine approval expiry refused$/u };

const expiryMs = 900_000;
const eventIdentity = z.object({ id: z.string() });
const approvedRequest = 'approved';
const unchangedReceipt = 'unchanged';
const expiredEvent = 'approval.expired';
const caseLostReply = 'lost reply';
const savedAppend = 'appended';
const caseHeadOutage = 'head outage';
const caseHistoryOutage = 'history outage';
const caseDuplicateRecovery = 'duplicate recovery';
const usedApproval = 'used';
const rejectedApproval = 'rejected';
const usedEvent = 'approval.used';
const decisionEvent = 'approval.decided';
const requestEvent = 'tool.approval_requested';
const requesterField = 'requesterId';
const turnField = 'turnId';
const assistantField = 'assistantId';
const createdChat = 'conversation.created';
const caseNonRoutine = 'non-routine';
const caseForgedCreation = 'forged creation';
const requestField = 'request';
const foreignSilo = 'foreign';
const denial = 'denied';

let fixture: Awaited<ReturnType<typeof expiryFixture>>;

/** Start a Routine whose tool call is waiting for approval. */
async function setup()
{
  fixture = await expiryFixture();
}

/** Restore test doubles and release the temporary event store. */
async function close()
{
  vi.restoreAllMocks();
  await fixture?.nats.close();
}
beforeEach(setup);
afterEach(close);

/** Apply the command at the fixture’s clock and optionally replay it. */
function expire(input = fixture.input, silo: string = RoutineExample.Silo, replay = false)
{
  return expireRoutineApproval(fixture.nats.store, silo, input,
    { enabled: true, replay, now: fixture.now });
}

/** Check the last valid millisecond and the first instant after expiry. */
async function boundary(kind: string)
{
  if (kind === approvedRequest)
    await fixture.decision();
  if (kind.includes('refused'))
    await fixture.use(kind);
  fixture.advance(expiryMs - 1);
  const before = await fixture.nats.store.head();
  const expireCheck = expect(await expire());
  expireCheck.toEqual({ status: unchangedReceipt });
  assert.equal(await fixture.nats.store.head(), before);
  fixture.advance(expiryMs);
  const result = await expire();
  assert.equal(result.status, RoutineExample.Confirmed);
  assert.equal(await fixture.nats.store.head(), before + 1);
  if (result.status !== RoutineExample.Confirmed)
    throw new Error('Missing expiry');
  const saved = await fixture.nats.store.readEvent(result.position);
  const eventCheck = expect(saved.event);
  eventCheck.toMatchObject({ type: expiredEvent, source: 'models',
    principal: { kind: MessageField.System, id: 'models' }, time: '2026-10-11T07:15:00.000Z',
    data: { approvalId: 'ask-Requested' } });
  const subsequentExpiry = expect(await expire());
  subsequentExpiry.toEqual(result);
  const current = await readApproval(fixture.nats.store, RoutineExample.Silo, 'ask-Requested',
    { deferInvalidation: true, now: fixture.now() });
  const currentCheck = expect(current);
  currentCheck.toMatchObject({ state: RefusalCase.Expired, canRetry: false });
  assert.equal(await fixture.nats.store.head(), before + 1);
}
it.each(['requested', approvedRequest, 'connection_refused', 'adapter_dispatch_refused'])(
  'expires offline %s at the original boundary, never one millisecond early', boundary);

/** Keep one expiry when a reply is lost or two callers compete. */
async function recovery(kind: string)
{
  fixture.advance(expiryMs);
  const store = fixture.nats.store;
  const append = store.append.bind(store);

  /** Save the event but interrupt the response to its caller. */
  async function loseReply(change: AppendCommand): Promise<never>
  {
    await append(change);
    throw new Error('private-service-canary');
  }
  if (kind === caseLostReply) {
    const appendSpy = vi.spyOn(store, 'append');
    appendSpy.mockImplementationOnce(loseReply);
    await assert.rejects(expire(), refusedExpiry);
  } else {
    const results = await Promise.all([expire(), expire()]);
    const responseCheck = expect(results[0]);
    responseCheck.toEqual(results[1]);
  }
  vi.restoreAllMocks();
  const original = await expire();
  await waitForDuplicateWindow(fixture.nats);
  await fixture.nats.stop();
  await fixture.nats.restart();
  const before = await fixture.nats.store.head();
  const expireCheck = expect(await expire());
  expireCheck.toEqual(original);
  assert.equal(await fixture.nats.store.head(), before);
}
it.each([caseLostReply, 'workers'])('recovers one reference after %s, dedupe expiry and restart',
  recovery);

/** Retain a saved receipt even if subsequent verification fails. */
async function acknowledgedExpiry(readFailure: string)
{
  fixture.advance(expiryMs);
  const store = fixture.nats.store;
  const append = store.append.bind(store);
  const before = await store.head();
  const expected = { status: RoutineExample.Confirmed, eventId: '', position: 0 };

  /** Capture the successful append before interrupting later reads. */
  async function acknowledgeThenFailReads(change: AppendCommand)
  {
    const result = await append(change);
    assert.equal(result.outcome?.kind, savedAppend);
    if (result.status !== savedAppend)
      throw new Error('Missing saved expiry');
    const event = eventIdentity.parse(change.event);
    expected.eventId = event.id;
    expected.position = result.sequence;
    if (readFailure === caseHeadOutage) {
      const headSpy = vi.spyOn(store, 'head');
      headSpy.mockRejectedValue(new Error('private-service-canary'));
    } else if (readFailure === caseHistoryOutage) {

      /** Fail the test reader after the append has succeeded. */
      function refuseHistory(): never
      {
        throw new Error('private-service-canary');
      }
      const readStreamSpy = vi.spyOn(store, 'readStream');
      readStreamSpy.mockImplementation(refuseHistory);
    } else {
      const afterDeadline = performance.now() + 10_001;
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockReturnValue(afterDeadline);
    }
    return result;
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementationOnce(acknowledgeThenFailReads);
  const result = await expire();
  const resultCheck = expect(result);
  resultCheck.toEqual(expected);
  vi.restoreAllMocks();
  const saved = await store.readEvent(expected.position);
  const eventCheck = expect(saved.event);
  eventCheck.toMatchObject({ id: expected.eventId, type: expiredEvent });
  const expireCheck = expect(await expire());
  expireCheck.toEqual(result);
  assert.equal(await store.head(), before + 1);
}
it.each([caseHeadOutage, caseHistoryOutage, 'expired read deadline'])(
  'retains the acknowledged expiry reference after %s', acknowledgedExpiry);

/** Refuse a competing result without the saved evidence needed to verify it. */
async function unprovenExpiry(kind: string)
{
  fixture.advance(expiryMs);
  const store = fixture.nats.store;
  const append = store.append.bind(store);

  /** Save a competing expiry before interrupting the original reader. */
  async function competeThenFailReads(change: AppendCommand)
  {
    if (kind === caseDuplicateRecovery) {
      assert.equal((await expire()).status, RoutineExample.Confirmed);
    } else {
      await fixture.decision();
    }
    const result = await append(change);
    if (kind === caseDuplicateRecovery) {
      assert.equal(result.status, savedAppend);
      assert.equal(result.outcome?.kind, 'duplicate_saved');
    } else {
      assert.equal(result.status, 'conflict');
    }
    const headSpy = vi.spyOn(store, 'head');
    headSpy.mockRejectedValue(new Error('private-service-canary'));
    return result;
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementationOnce(competeThenFailReads);
  await assert.rejects(expire(), refusedExpiry);
  vi.restoreAllMocks();
  const position = await store.head('approval-ask-Requested');
  const saved = await store.readEvent(position);
  if (kind === caseDuplicateRecovery) {
    assert.equal(saved.event.type, expiredEvent);
    const expireCheck = expect(await expire());
    expireCheck.toEqual({ status: RoutineExample.Confirmed, eventId: saved.event.id, position });
  } else {
    assert.equal(saved.event.type, decisionEvent);
  }
  assert.equal(await store.head('approval-ask-Requested'), position);
}
it.each([caseDuplicateRecovery, 'conflict'])(
  'requires saved history after %s when reads fail', unprovenExpiry);

/** Race approval use or rejection against an expiry. */
async function race(kind: string)
{
  fixture.advance(expiryMs);
  const append = fixture.nats.store.append.bind(fixture.nats.store);

  /** Record the competing decision immediately before the expiry append. */
  async function competing(change: AppendCommand)
  {
    if (kind === usedApproval)
      await fixture.use();
    else await fixture.decision(kind);
    return append(change);
  }
  const appendSpy = vi.spyOn(fixture.nats.store, 'append');
  appendSpy.mockImplementationOnce(competing);
  const result = await expire();
  assert.equal(result.status, kind === rejectedApproval ? RoutineExample.Confirmed : unchangedReceipt);
  const position = await fixture.nats.store.head('approval-ask-Requested');
  const latest = await fixture.nats.store.readEvent(position);
  assert.equal(latest.event.type, kind === usedApproval ? usedEvent : decisionEvent);
}
it.each([approvedRequest, rejectedApproval, usedApproval])('refolds a competing %s without overwriting it', race);

/** Honour a terminal proof without trying to expire the approval again. */
async function noRetry(evidence: string | undefined)
{
  await fixture.use(evidence);
  fixture.advance(expiryMs);
  const before = await fixture.nats.store.head();
  const expireCheck = expect(await expire());
  expireCheck.toEqual({ status: unchangedReceipt });
  const current = await readApproval(fixture.nats.store, RoutineExample.Silo, 'ask-Requested',
    { deferInvalidation: true });
  assert.equal(current.canRetry, false);
  assert.equal(await fixture.nats.store.head(), before);
}
it.each([undefined, 'transport_uncertain', 'adapter_response_received'])(
  'leaves used approvals without retry authority: %s', noRetry);

/** Reject approval evidence attached to a different request or occurrence. */
async function refuses(kind: string)
{
  fixture.advance(expiryMs);
  const store = fixture.nats.store;
  const read = store.readStream.bind(store);

  /** Alter the selected history field without changing the stored events. */
  async function* changed(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      const event = structuredClone(row.event);
      const data = savedEventFields.parse(event.data);
      if (event.type === requestEvent &&
          [requesterField, turnField, assistantField].includes(kind))
        data[kind] = foreignSilo;
      if (event.type === createdChat) {
        if (kind === caseNonRoutine)
          delete data['routinePreparation'];
        if (kind === caseForgedCreation)
          event.source = 'models';
      }
      if (event.type === RoutineRecord.Created && kind.endsWith('Revision'))
        data[kind] = 2;
      event.data = data;
      yield { ...row, event };
    }
  }
  const readStreamSpy = vi.spyOn(store, 'readStream');
  readStreamSpy.mockImplementation(changed);
  const input = structuredClone(fixture.input);
  if (kind === RoutineExample.Occurrence)
    input.occurrenceId = foreignSilo;
  if (kind === requestField)
    input.request.eventId = foreignSilo;
  const before = await store.head();
  const installation = kind === RefusalCase.SiloField ? foreignSilo : RoutineExample.Silo;
  await assert.rejects(expire(input, installation), refusedExpiry);
  assert.equal(await store.head(), before);
}
it.each([RefusalCase.SiloField, requesterField, turnField, assistantField, RoutineExample.Occurrence, requestField,
  caseNonRoutine, caseForgedCreation, 'definitionRevision', 'scheduleRevision', 'controlRevision'])(
  'refuses changed %s without appending or disclosing data', refuses);

/** Leave the approval untouched during replay or while expiry is disabled. */
async function disabled()
{
  fixture.advance(expiryMs);
  const before = await fixture.nats.store.head();
  const expireCheck = expect(await expire(undefined, RoutineExample.Silo, true));
  expireCheck.toEqual({ status: RoutineExample.Disabled });
  const expireRoutineApprovalCheck = expect(await expireRoutineApproval(fixture.nats.store, RoutineExample.Silo, fixture.input));
  expireRoutineApprovalCheck
    .toEqual({ status: RoutineExample.Disabled });
  assert.equal(await fixture.nats.store.head(), before);
}
it('does nothing during replay or without explicit enablement', disabled);

/** Read an existing terminal decision without adding an expiry. */
async function terminalRead(kind: string)
{
  fixture.advance(60_000);
  if (kind === denial)
    await fixture.decision(rejectedApproval);
  else await fixture.save('approval.cancelled', 'approval-ask-Requested',
    { approvalId: 'ask-Requested' });
  fixture.advance(expiryMs);
  const before = await fixture.nats.store.head();
  const result = await expire();
  assert.equal(result.status, kind === denial ? RoutineExample.Confirmed : unchangedReceipt);
  const expireCheck = expect(await expire());
  expireCheck.toEqual(result);
  assert.equal(await fixture.nats.store.head(), before);
}
it.each([denial, 'cancelled'])('reads a saved %s terminal without appending', terminalRead);

/** Reject dispatch evidence for a different tool call. */
async function foreignProof(field: string)
{
  await fixture.use('connection_refused');
  fixture.advance(expiryMs);
  const store = fixture.nats.store;
  const read = store.readStream.bind(store);

  /** Alter the selected history field without changing the stored events. */
  async function* changed(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      if (row.event.type !== RoutineRecord.Dispatch) {
        yield row;
        continue;
      }
      const data = savedEventFields.parse(row.event.data);
      yield { ...row, event: { ...row.event, data: { ...data, [field]: foreignSilo } } };
    }
  }
  const readStreamSpy = vi.spyOn(store, 'readStream');
  readStreamSpy.mockImplementation(changed);
  const before = await store.head();
  await assert.rejects(expire(), refusedExpiry);
  assert.equal(await store.head(), before);
}
it.each(['conversationId', turnField, 'serverId', 'toolName'])(
  'rejects unsent proof with a foreign %s', foreignProof);
