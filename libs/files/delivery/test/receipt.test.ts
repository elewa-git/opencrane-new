/** @file Check which delivery receipts survive a Server or Computer restart. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';

import { alreadyDelivered } from '../src/receipt.ts';

// Keep the historical wire values independent of the current event definitions.
const deliveryRecorded = 'file.delivered';
const uploadRecorded = 'file.uploaded';
const human = 'human';
const fileId = 'notes';
const computerId = 'desktop';
const receipt: StoredEvent = {
  sequence: 1,
  event: {
    id: 'saved',
    commandId: 'delivery',
    subject: 'conversation-chat',
    type: deliveryRecorded,
    source: 'test',
    silo: 'test',
    time: '2026-11-07T10:00:00.000Z',
    principal: { kind: human, id: 'alice' },
    correlation: {},
    data: { conversationId: 'chat', fileId, computerId, sha256: 'a'.repeat(64) },
  },
};

function acceptsRecordedOutcomes()
{
  const legacy = alreadyDelivered([receipt], fileId, computerId);
  assert.equal(legacy, true);
  for (const outcome of ['saved', 'kept_existing']) {
    const data = { ...receipt.event.data, outcome };
    const event = { ...receipt.event, data };
    const saved = { ...receipt, event };
    const matching = alreadyDelivered([saved], fileId, computerId);
    assert.equal(matching, true);
  }
}

function requiresBothIdentifiers()
{
  const event = { ...receipt.event, type: uploadRecorded, data: {} };
  const unrelated = { ...receipt, event };
  const differentFile = alreadyDelivered([receipt], 'other', computerId);
  const differentComputer = alreadyDelivered([receipt], fileId, 'laptop');
  const noReceipt = alreadyDelivered([unrelated], fileId, computerId);
  const laterReceipt = alreadyDelivered([unrelated, receipt], fileId, computerId);
  assert.equal(differentFile, false);
  assert.equal(differentComputer, false);
  assert.equal(noReceipt, false);
  assert.equal(laterReceipt, true);
}

function rejectsInvalidReceipt()
{
  const event = { ...receipt.event, data: { fileId, computerId } };
  const invalid = { ...receipt, event };
  function readInvalidReceipt()
  {
    alreadyDelivered([invalid], fileId, computerId);
  }
  assert.throws(readInvalidReceipt, Error);
  const firstMatches = alreadyDelivered([receipt, invalid], fileId, computerId);
  assert.equal(firstMatches, true);
}

it('recognises old, saved and kept-existing receipts', acceptsRecordedOutcomes);
it('requires this exact upload on this computer', requiresBothIdentifiers);
it('validates each receipt until the first match', rejectsInvalidReceipt);
