/** @file Keep control leases distinct from old records and unconfirmed returns. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import {
  takeoverClosureUnknownDataSchema,
  takeoverEndedWithProofDataSchema,
  takeoverEndReasonSchema,
  takeoverEvents,
  takeoverFailedDataSchema,
  takeoverPausedDataSchema,
  takeoverPausingDataSchema,
  takeoverRequestedDataSchema,
  takeoverRenewedDataSchema,
  takeoverStartedLeaseDataSchema,
} from '../src/control.ts';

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

const eventNames = [
  'takeover.refused',
  'takeover.requested',
  'takeover.pausing',
  'takeover.paused',
  'takeover.failed',
  'takeover.renewed',
  'takeover.return_requested',
  'takeover.closure_unknown',
];
const reasons = ['returned', disconnected, 'expired', 'revoked', 'proxy_failure', 'generation_lost'];

function keepsWireChoices()
{
  const names: string[] = [];
  for (const definition of takeoverEvents)
    names.push(definition.type);

  assert.deepEqual(names, eventNames);
  assert.deepEqual(takeoverEndReasonSchema.options, reasons);
  assert.deepEqual(Object.keys(takeoverEndReasonSchema.enum), reasons);
}

const binding = {
  ...identity,
  generation: owner.generation,
  podUid: owner.podUid,
  takeoverId: owner.takeoverId,
};
const stopped = {
  ...binding,
  bridgeEpoch: 'bridge_1',
  supervisorEpoch: 'supervisor_2',
  affectedTurnIds: lease.affectedTurnIds,
};
const exited = 'exited';
const pending = 'unavailable';
const complete = 'complete';

function checksPauseProof()
{
  const pausing = { ...stopped, executionProof: exited, quietProof: pending };
  const paused = { ...stopped, quietProof: complete };
  assert.deepEqual(takeoverPausingDataSchema.parse(pausing), pausing);
  assert.deepEqual(takeoverPausedDataSchema.parse(paused), paused);
  const premature = takeoverPausedDataSchema.safeParse(pausing);
  const late = takeoverPausingDataSchema.safeParse(paused);
  assert.equal(premature.success, false);
  assert.equal(late.success, false);
}

const requested = 'requester_requested';
const timeout = 'pause_timeout';

function recordsRequestsBeyondTheBridgeLimit()
{
  const affectedTurnIds = Array<string>(65);
  affectedTurnIds.fill('turn_3');
  const request = {
    ...binding,
    requesterId: owner.requesterId,
    requesterEventId: owner.requesterEventId,
    conversationId: owner.conversationId,
    leaseId: owner.leaseId,
    reason: requested,
    affectedTurnIds,
  };
  const failed = { ...binding, reason: timeout, affectedTurnIds };
  const oversized = { ...stopped, affectedTurnIds, quietProof: complete };
  const result = takeoverPausedDataSchema.safeParse(oversized);
  assert.equal(result.success, false);
  assert.deepEqual(takeoverRequestedDataSchema.parse(request), request);
  assert.deepEqual(takeoverFailedDataSchema.parse(failed), failed);
}

it('preserves saved control event names and reasons for ending a lease', keepsWireChoices);
it('distinguishes executor exit from proof of a quiet desktop', checksPauseProof);
it('records a timeout for a request above the bridge limit', recordsRequestsBeyondTheBridgeLimit);
