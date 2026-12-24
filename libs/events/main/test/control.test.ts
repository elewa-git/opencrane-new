/** @file Keep control leases distinct from old records and unconfirmed returns. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import {
  takeoverClosureUnknownDataSchema,
  takeoverEndedWithProofDataSchema,
  takeoverRenewedDataSchema,
  takeoverStartedLeaseDataSchema,
} from '../src/takeover.ts';

const identity = {
  assistantId: 'assistant_1',
  computerId: 'desktop_4',
};
const owner = {
  ...identity,
  generation: 3,
  podUid: 'pod_7',
  conversationId: 'conversation_3',
  requesterId: 'member_5',
  requesterEventId: 'message_2',
  takeoverId: 'control_6',
  leaseId: 'lease_8',
  writerSessionId: 'writer_2',
};
const renewal = {
  ...owner,
  proxyInstanceId: 'proxy_6',
  expiresAt: '2026-10-02T23:58:00.000Z',
  originalExpiresAt: '2026-10-02T23:59:00.000Z',
};
const lease = {
  ...renewal,
  affectedTurnIds: ['turn_3'],
  quietReceiptId: 'quiet_3',
};
const disconnected = 'disconnect';
const closed = {
  ...owner,
  reason: disconnected,
  closureReceiptId: 'closed_4',
  startedAt: '2026-10-02T23:53:00.000Z',
  endedAt: '2026-10-02T23:56:00.000Z',
  canStartNewWork: false,
};

function requiresProofToStart()
{
  assert.deepEqual(takeoverStartedLeaseDataSchema.parse(lease), lease);
  const historical = { ...identity, requestedBy: owner.requesterId };
  const missingReceipt = { ...lease, quietReceiptId: undefined };
  for (const record of [historical, renewal, missingReceipt])
  {
    const result = takeoverStartedLeaseDataSchema.safeParse(record);
    assert.equal(result.success, false);
  }
}

function checksRenewal()
{
  assert.deepEqual(takeoverRenewedDataSchema.parse(renewal), renewal);
  const missingExpiry = { ...renewal, originalExpiresAt: undefined };
  for (const record of [lease, missingExpiry])
  {
    const result = takeoverRenewedDataSchema.safeParse(record);
    assert.equal(result.success, false);
  }
}

function separatesConfirmedClosure()
{
  const unconfirmed = { ...owner, requestedEndReason: disconnected };
  assert.deepEqual(takeoverClosureUnknownDataSchema.parse(unconfirmed), unconfirmed);
  assert.deepEqual(takeoverEndedWithProofDataSchema.parse(closed), closed);
  const extra = takeoverClosureUnknownDataSchema.safeParse(closed);
  assert.equal(extra.success, false);
  const historical = { ...identity, endedBy: owner.requesterId };
  const missingReceipt = { ...closed, closureReceiptId: undefined };
  for (const record of [historical, unconfirmed, missingReceipt])
  {
    const result = takeoverEndedWithProofDataSchema.safeParse(record);
    assert.equal(result.success, false);
  }
}

it('requires proof of a quiet Computer to start a writer lease', requiresProofToStart);
it('checks the owner and original expiry on renewal', checksRenewal);
it('keeps an unconfirmed return separate from proof of closure', separatesConfirmedClosure);
