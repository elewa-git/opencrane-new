/** @file Verify budget replies without a running gateway or a live spending account. */
import assert from 'node:assert/strict';

import { it } from 'vitest';

import { budgetReply } from '../src/command-reply.ts';

const appended = 'appended';
const conflict = 'conflict';
const refused = 'refused';
const payerUnavailable = 'spending_choice_unavailable';
const organisation = 'global';
const group = 'paying_group';
const stopping = 'stopping';
const notRecorded = 'not_recorded';
const memberId = 'admin';
const commandId = 'limit-change';
const requested = { scope: organisation, ceilingCents: 3000 } as const;
const command = { ...requested, commandId, expectedSequence: 2 };
const receipt = {
  ...requested,
  commandId,
  eventId: commandId,
  setBy: memberId,
  time: '2026-12-20T10:00:00Z',
  sequence: 3,
  stop: { status: notRecorded },
};
const usage = {
  todayCents: 2, monthCents: 3, reservedCents: 0, dailyCeilingCents: 200,
  ceilingCents: 4000, monthlyLimitReached: false,
};
const ceiling = { ...usage, scope: group, scopeId: 'sales' };
const budget = {
  ...usage,
  sequence: 7,
  defaultPayingGroupId: null,
  periodStart: null,
  dailyLimitReached: false,
  ceilings: [ceiling],
  stops: [{ id: commandId, position: 3, reasons: [] }],
  stoppedWork: [{ conversationId: 'chat', turnId: 'first', stopId: commandId }],
};

/** A recovered receipt describes the earlier write even if today's limit has changed. */
async function confirmed()
{
  const stop = { status: stopping, stopId: commandId };
  for (const saved of [receipt, { ...receipt, stop }])
  {
    const expected = { status: appended, receipt: saved, budget };
    const wire = { ...expected, extra: 'private', budget: { ...budget, diagnostic: 'private' } };
    const reply = Response.json(wire);
    const result = await budgetReply(reply, command, memberId);
    assert.deepEqual(result, expected);
  }
}

/** Keep an outdated revision distinct from lost access and a missing spending choice. */
async function publicRefusals()
{
  const outdated = { status: conflict, budget };
  const missing = { status: refused, reason: payerUnavailable };
  const refusal = { status: refused };
  const cases = [
    { status: 409, body: outdated },
    { status: 422, body: missing },
    { status: 400, body: refusal },
    { status: 403, body: refusal },
    { status: 503, body: refusal },
  ];
  for (const { status, body } of cases)
  {
    const response = Response.json(body, { status });
    const result = await budgetReply(response, command, memberId);
    assert.deepEqual(result, body);
  }
}

/** Never acknowledge another member's write, invalid money or an incomplete stop. */
async function unrelatedReceipt()
{
  const receipts = [
    { ...receipt, commandId: 'another' },
    { ...receipt, setBy: 'another' },
    { ...receipt, ceilingCents: 3200 },
    { ...receipt, ceilingCents: 3.5 },
    { ...receipt, stop: { status: stopping } },
    { ...receipt, stop: { status: stopping, stopId: 'another' } },
  ];
  for (const saved of receipts)
  {
    const reply = Response.json({ status: appended, receipt: saved, budget });
    const result = budgetReply(reply, command, memberId);
    await assert.rejects(result);
  }
}

/** Refuse to reflect malformed private failures or match an unexpected HTTP code. */
async function malformed()
{
  const responses = [
    Response.json({ status: appended, receipt, budget }, { status: 409 }),
    Response.json({ status: refused }, { status: 422 }),
    Response.json({ status: refused }, { status: 307 }),
    Response.json({ status: appended, budget }),
    Response.json({ status: conflict }, { status: 409 }),
    new Response('malformed'),
  ];
  for (const response of responses)
  {
    const result = budgetReply(response, command, memberId);
    await assert.rejects(result);
  }
}

it('preserves the original receipt, stop and current usage on replay', confirmed);
it('returns only the documented budget refusal for each status', publicRefusals);
it('requires the signed budget command and evidence of the recorded stop', unrelatedReceipt);
it('rejects incomplete or inconsistent private replies', malformed);
