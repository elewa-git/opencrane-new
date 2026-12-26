/** @file Keep the exact decision time and the recorded reason when an approval ends. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { parseEventByType } from '@opencrane/events/parse';
import { auditTrail } from '@opencrane/projections/audit';
import { envelope } from '@opencrane/event-store/model-event';
import { readApproval } from '@opencrane/models/approvals';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { history } from '@opencrane/event-store/event-history';

import { approvalFixture } from '../../../support/approvals/approval-fixture.ts';
import { SharedEvent, MessageField } from '../../../conversations/examples.ts';
import {
  ApprovalEvent, ApprovalState, Cancellation, approvalTimeoutMs, conversationStream,
  conversationClosed,
} from './examples.ts';

const datedApprovalEnds = [
  [ApprovalEvent.Decided, { decision: ApprovalState.Approved, decidedBy: 'alice' }, ApprovalState.Approved,
    { decidedAt: '2026-10-12T10:01:00.000Z' }],
  [ApprovalEvent.Decided, { decision: ApprovalState.Rejected, decidedBy: 'alice' }, ApprovalState.Denied,
    { decidedAt: '2026-10-12T10:01:00.000Z', endedAt: '2026-10-12T10:01:00.000Z' }],
  [ApprovalEvent.Expired, {}, ApprovalState.Expired, { endedAt: '2026-10-12T10:01:00.000Z' }],
  [ApprovalEvent.Cancelled, {}, ApprovalState.Cancelled, { endedAt: '2026-10-12T10:01:00.000Z' }],
  [ApprovalEvent.Used, { permitId: 'dated-permit' }, ApprovalState.Uncertain,
    { usedAt: '2026-10-12T10:01:00.000Z',
      uses: [{ permitId: 'dated-permit', usedAt: '2026-10-12T10:01:00.000Z' }] }],
] as const;

/** Keep the original decision and expiry times across restart and replay. */
async function preservesApprovalDates(type: string, details: object, state: string,
  dates: object)
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const initial = (await setup.read()).cards[0]!;
    const initialCheck = expect(initial);
    initialCheck.not.toHaveProperty('decidedAt');
    initialCheck.not.toHaveProperty('usedAt');
    initialCheck.not.toHaveProperty('endedAt');
    const approvalId = initial.approvalId;
    const rows = await history(setup.nats.store, `approval-${approvalId}`, 'test');
    const saved = { ...rows[0]!.event, id: 'dated-approval-end', commandId: 'dated-end',
      time: '2026-10-12T10:01:00.000Z', type, data: { approvalId, ...details } };
    await setup.nats.seed([saved]);
    const before = (await setup.read()).cards[0]!;
    const beforeCheck = expect(before);
    beforeCheck.toMatchObject({ state, requestedAt: rows[0]!.event.time, ...dates });
    const beforeCheckAgain = expect(before);
    beforeCheckAgain.not.toHaveProperty('cancelReason');
    await setup.restart();
    await setup.runner.rebuild(auditTrail);
    await setup.restartReader();
    const responseCheck = expect((await setup.read()).cards[0]);
    responseCheck.toEqual(before);
    const later = new Date(Date.now() + 60_000);
    const delayed = await readApproval(setup.nats.store, 'test', approvalId, { now: later });
    const delayedCheck = expect(delayed);
    delayedCheck.toMatchObject({ state, requestedAt: rows[0]!.event.time, ...dates });
  } finally {
    await setup.close();
  }
}

it.each(datedApprovalEnds)('keeps saved UTC dates for %s / %s after restart and replay',
  preservesApprovalDates, approvalTimeoutMs);

/** Return UTC times even when an event was recorded with a local offset. */
async function replaysOffsetApprovalDates(type: string, details: object, state: string,
  dates: object)
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const original = (await setup.read()).cards[0]!;
    const current = await readApproval(setup.nats.store, 'test', original.approvalId);
    const approvalId = 'f'.repeat(64);
    const subject = `approval-${approvalId}`;
    const request = { ...current.request, approvalId };
    const requested = { ...envelope('test', subject, ApprovalEvent.Requested, request),
      time: '2026-10-12T12:00:00+02:00' };
    const ended = { ...envelope('test', subject, type, { approvalId, ...details }),
      time: '2026-10-12T12:01:00+02:00' };
    assert.equal(parseEventByType(requested).success, true);
    assert.equal(parseEventByType(ended).success, true);
    await setup.nats.seed([requested, ended]);
    await setup.restart();
    await setup.runner.rebuild(auditTrail);
    await setup.restartReader();
    const replayed = await readApproval(setup.nats.store, 'test', approvalId);
    const expected = { state, requestedAt: '2026-10-12T10:00:00.000Z', ...dates };
    const replayedCheck = expect(replayed);
    replayedCheck.toMatchObject(expected);
    const response = await setup.read();

    /** Identify an approval whose saved timestamp has an offset. */
    function isOffsetApproval(card: (typeof response.cards)[number])
    {
      return card.approvalId === approvalId;
    }
    const findCheck = expect(response.cards.find(isOffsetApproval));
    findCheck.toMatchObject(expected);
  } finally {
    await setup.close();
  }
}

it.each(datedApprovalEnds)('replays offset dates as UTC for %s / %s in cards replies',
  replaysOffsetApprovalDates, approvalTimeoutMs);

/** Preserve all six fractional digits when converting a timestamp to UTC. */
async function keepsMicrosecondsInOffsetApprovalDates()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const original = (await setup.read()).cards[0]!;
    const current = await readApproval(setup.nats.store, 'test', original.approvalId);
    const approvalId = 'e'.repeat(64);
    const subject = `approval-${approvalId}`;
    const request = { ...current.request, approvalId };
    const requested = { ...envelope('test', subject, ApprovalEvent.Requested, request),
      time: '2026-10-12T12:00:00.123456+02:00' };
    const decided = { ...envelope('test', subject, ApprovalEvent.Decided,
      { approvalId, decision: ApprovalState.Approved, decidedBy: 'alice' }),
      time: '2026-10-12T12:01:00.123456+02:00' };
    const used = { ...envelope('test', subject, ApprovalEvent.Used,
      { approvalId, permitId: 'microsecond-permit' }),
      time: '2026-10-12T12:02:00.123456+02:00' };
    const ended = { ...envelope('test', subject, ApprovalEvent.Expired, { approvalId }),
      time: '2026-10-12T12:03:00.123456+02:00' };
    await setup.nats.seed([requested, decided, used, ended]);
    await setup.restart();
    await setup.runner.rebuild(auditTrail);
    await setup.restartReader();

    const response = await setup.read();

    /** Identify an approval whose saved timestamp has an offset. */
    function isOffsetApproval(card: (typeof response.cards)[number])
    {
      return card.approvalId === approvalId;
    }
    const findCheck = expect(response.cards.find(isOffsetApproval));
    findCheck.toMatchObject({
      requestedAt: '2026-10-12T10:00:00.123456Z',
      decidedAt: '2026-10-12T10:01:00.123456Z',
      usedAt: '2026-10-12T10:02:00.123456Z',
      endedAt: '2026-10-12T10:03:00.123456Z',
      uses: [{ permitId: 'microsecond-permit', usedAt: '2026-10-12T10:02:00.123456Z' }],
    });
  } finally {
    await setup.close();
  }
}

it('keeps six fractional digits when offset approval dates reach parsed cards replies',
  keepsMicrosecondsInOffsetApprovalDates, approvalTimeoutMs);

const recordedCancellations = [
  [conversationClosed, { conversationId: 'conversation', closedBy: 'alice' },
    conversationStream, 'conversation_closed'],
  [SharedEvent.MessagePosted, { conversationId: 'conversation', authorId: 'alice',
    authorKind: MessageField.Human, contentType: MessageField.Text },
    conversationStream, 'new_message'],
  ['mcp.server_unpublished', { serverId: 'fixture', unpublishedBy: 'alice' },
    'mcp-fixture', 'unpublished'],
] as const;

/** Show the precise reason supported by the original cancellation event. */
async function recordsCancellationCause(type: string, data: EventPayload, subject: string,
  cancelReason: string)
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const approvalId = (await setup.read()).cards[0]!.approvalId;
    let payload = data;
    if (type === SharedEvent.MessagePosted) {
      const encrypted = ({ utterance: 'New request' });
      payload = { ...data, ...encrypted };
    }
    await setup.append(subject, type, payload);
    const current = await readApproval(setup.nats.store, 'test', approvalId);
    const currentCheck = expect(current);
    currentCheck.toMatchObject({ state: ApprovalState.Cancelled, cancelReason });
    const rows = await history(setup.nats.store, `approval-${approvalId}`, 'test');
    const end = rows.at(-1)!.event;
    const dataCheck = expect(end.data);
    dataCheck.toEqual({ approvalId, cancelReason });
    const currentCheckAgain = expect(current);
    currentCheckAgain.toHaveProperty('endedAt', end.time);
    await setup.restart();
    await setup.runner.rebuild(auditTrail);
    const readApprovalCheck = expect(await readApproval(setup.nats.store, 'test', approvalId));
    readApprovalCheck.toEqual(current);
    for (const raw of ['secret-token', 'hello', 'order=42', '{"result":"done"}']) {
      const unsafe = { ...end, data: { approvalId, cancelReason: raw } };
      assert.equal(parseEventByType(unsafe).success, false);
    }
  } finally {
    await setup.close();
  }
}

it.each(recordedCancellations)('records only the saved cancellation cause for %s',
  recordsCancellationCause, approvalTimeoutMs);

/** Explain a connection change without returning the private value. */
async function changedConnection()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const before = await readToolPolicy(setup.nats.store, 'test', 'fixture');
    const data = { ...before.catalogue!, connectionId: 'replacement-connection' };
    await setup.append('mcp-fixture', 'mcp.server_discovered', data);
    const card = (await setup.read()).cards[0]!;
    const cardCheck = expect(card);
    cardCheck.toMatchObject({ state: ApprovalState.Cancelled, cancelReason: Cancellation.Connection });
    const rows = await history(setup.nats.store, `approval-${card.approvalId}`, 'test');
    const atCheck = expect(rows.at(-1)!.event.data);
    atCheck.toEqual({ approvalId: card.approvalId,
      cancelReason: Cancellation.Connection });
  } finally {
    await setup.close();
  }
}

it('records a changed connection without exposing its value', changedConnection);

/** Leave out a cancellation cause that the recorded history cannot prove. */
async function omitsUnprovedCause()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const first = (await setup.read()).cards[0]!;
    const current = await readApproval(setup.nats.store, 'test', first.approvalId);
    const approvalId = 'e'.repeat(64);
    const request = { ...current.request, approvalId, turnId: 'missing-turn' };
    await setup.append(`approval-${approvalId}`, ApprovalEvent.Requested, request);
    const cancelled = await readApproval(setup.nats.store, 'test', approvalId);
    assert.equal(cancelled.state, ApprovalState.Cancelled);
    const cancelledCheck = expect(cancelled);
    cancelledCheck.not.toHaveProperty('cancelReason');
    const rows = await history(setup.nats.store, `approval-${approvalId}`, 'test');
    const atCheck = expect(rows.at(-1)!.event.data);
    atCheck.toEqual({ approvalId });
  } finally {
    await setup.close();
  }
}

it('omits a cancellation cause when no saved event proves it', omitsUnprovedCause);
