import { assert, expect, it } from 'vitest';

import { originalCallStatusSchema } from '../src/original-call.ts';

// Include one invalid example alongside the outcomes a participant can receive.
const outcomeExample = {
  Unsent: 'not_dispatched',
  Replied: 'responded',
  Uncertain: 'outcome_unknown',
  Invalid: 'failed',
} as const;

const requestedAt = '2026-11-19T14:03:00Z';
const usedAt = '2026-11-19T14:03:05Z';
const status = {
  logicalRequestId: 'a'.repeat(64),
  approvalId: 'b'.repeat(64),
  turnId: 'turn-1',
  requesterId: 'alex',
  requestedAt,
  expiresAt: '2026-11-19T14:04:00Z',
};
const permit = { requestId: 'first-permit', usedAt };

function acceptsSavedStatus()
{
  for (const retry of ['eligible', 'unknown', 'ended']) {
    const body = { ...status, retry, attempts: [permit] };
    const checked = expect(originalCallStatusSchema.parse(body));
    checked.toStrictEqual(body);
  }
}

function readsObservations()
{
  const observations = [
    { outcome: outcomeExample.Unsent, evidence: 'connection_refused' },
    { outcome: outcomeExample.Unsent, evidence: 'dispatch_refused' },
    { outcome: outcomeExample.Replied, evidence: 'response_received' },
    { outcome: outcomeExample.Uncertain, evidence: 'transport_uncertain' },
    { outcome: outcomeExample.Unsent, evidence: 'adapter_dispatch_refused' },
    { outcome: outcomeExample.Replied, evidence: 'adapter_response_received' },
    { outcome: outcomeExample.Uncertain, evidence: 'adapter_transport_uncertain' },
  ];
  for (const observation of observations) {
    const dates = { startedAt: usedAt, observedAt: '2026-11-19T14:03:06Z' };
    const attempt = { ...permit, ...observation, ...dates };
    const reply = { ...status, retry: 'unknown', attempts: [attempt] };
    const checked = expect(originalCallStatusSchema.parse(reply));
    checked.toStrictEqual(reply);
  }
}

function rejectsPrivateFields()
{
  const reply = { ...status, retry: 'ended', attempts: [permit] };
  const invalid = [
    { ...reply, arguments: {} }, { ...reply, credential: 'private' },
    { ...reply, attempts: [{ ...permit, result: {} }] },
    { ...reply, attempts: [{ ...permit, evidence: 'not_checked' }] },
    { ...reply, attempts: [{ ...permit, outcome: outcomeExample.Invalid }] },
    { ...reply, retry: 'retry' }, { ...reply, approvalId: 'short' },
    { ...reply, logicalRequestId: 'A'.repeat(64) },
  ];
  for (const body of invalid)
    assert.equal(originalCallStatusSchema.safeParse(body).success, false);
}

it('keeps a dated permit even when the outcome is not yet saved', acceptsSavedStatus);
it('accepts dispatch and adapter evidence in dated attempts', readsObservations);
it('rejects private payloads and unrecognised outcomes or retry states', rejectsPrivateFields);
