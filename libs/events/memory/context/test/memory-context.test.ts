import { expect, it } from 'vitest';

import { memoryContextRecordedDataSchema } from '../src/memory-context.ts';
import {
  MemoryContextAction, MemoryContextEventType, MemoryContextReason, MemoryDelivery,
} from '../src/values.ts';

const unsupportedChoice = 'other';
const prepared = {
  conversationId: 'conversation',
  turnId: 'turn',
  requesterId: 'member',
  assistantId: 'assistant',
  computerId: 'computer',
  generation: 1,
  threadId: 'thread',
  inputGeneration: 'input',
  projectionGeneration: 'projection',
  action: MemoryContextAction.Prepared,
  delivery: null,
  callDigest: null,
  dispatchDigest: null,
  additions: [],
  scopePositions: [],
  byteCount: 0,
  hasOmissions: false,
  reason: MemoryContextReason.None,
};
const initial = {
  ...prepared, action: MemoryContextAction.Loaded, delivery: MemoryDelivery.Initial,
};
const digest = 'a'.repeat(64);
const recall = {
  ...initial, delivery: MemoryDelivery.Recall, callDigest: digest, dispatchDigest: digest,
};
const withdrawn = {
  ...prepared, action: MemoryContextAction.Invalidated, reason: MemoryContextReason.AccessChanged,
};
const ended = {
  ...prepared, action: MemoryContextAction.Ended, reason: MemoryContextReason.Ended,
};

function checkWireValues()
{
  const names = Object.values(MemoryContextEventType);
  const actions = Object.values(MemoryContextAction);
  const deliveries = Object.values(MemoryDelivery);
  const reasons = Object.values(MemoryContextReason);
  const expectedReasons = ['none', 'content_changed', 'access_changed', 'expired', 'ended',
    'unavailable'];
  const namesCheck = expect(names);
  const actionsCheck = expect(actions);
  const deliveriesCheck = expect(deliveries);
  const reasonsCheck = expect(reasons);
  namesCheck.toEqual(['agent.memory_context_recorded']);
  actionsCheck.toEqual(['prepared', 'loaded', 'invalidated', 'ended']);
  deliveriesCheck.toEqual(['initial', 'recall']);
  reasonsCheck.toEqual(expectedReasons);
}

function acceptsSavedTurns()
{
  const records = [prepared, initial, recall, withdrawn, ended];
  for (const record of records)
  {
    const result = memoryContextRecordedDataSchema.parse(record);
    const resultCheck = expect(result);
    resultCheck.toEqual(record);
  }
}

function refusesMismatchedFields()
{
  const invalid = [
    { ...prepared, action: unsupportedChoice },
    { ...initial, delivery: unsupportedChoice },
    { ...initial, dispatchDigest: digest },
    { ...recall, callDigest: null },
    { ...withdrawn, reason: MemoryContextReason.None },
    { ...withdrawn, reason: unsupportedChoice },
    { ...ended, reason: MemoryContextReason.AccessChanged },
  ];
  for (const record of invalid)
  {
    const result = memoryContextRecordedDataSchema.safeParse(record);
    const accepted = expect(result.success);
    accepted.toBe(false);
  }
}

it('keeps the exact event, action, delivery and reason names', checkWireValues);
it('reads preparation, both forms of delivery, withdrawal and closure', acceptsSavedTurns);
it('rejects extra values and fields from another action', refusesMismatchedFields);
