import { damageEventData } from '@opencrane/events-envelope/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { requireRecordedActiveTurn } from '../src/checks/turn-binding-check.ts';

const server = 'opencrane-server';
const refusal = 'Turn is not active';
const legacy = {
  thread: 'thread', conversation: 'chat', requester: 'alice', task: 'chat_turn', model: 'model',
};
const provider = { providerId: 'primary', bindingSequence: 42, sharingClass: 'shared_only' } as const;
const signed = { ...legacy, ...provider };
const original = {
  threadId: 'thread', conversationId: 'chat', requesterId: 'alice', task: 'chat_turn',
};
const bound = { ...original, ...provider, model: 'model', computerId: 'computer' };

/** Allow the tests to supply earlier event shapes and malformed saved fields. */
function start(data: EventPayload, source = server): StoredEvent
{
  const event = {
    id: 'start', subject: 'computer-assistant', type: 'computer.turn_started', silo: 'test',
    time: '2026-10-09T00:00:00Z', correlation: {}, source, data,
  };
  return { sequence: 1, event };
}

/** Retain the existing event identity for both earlier and provider-bound starts. */
function acceptsMatchingStart()
{
  const earlier = start(original);
  const managed = start(bound);
  expect(requireRecordedActiveTurn(legacy, earlier, undefined)).toBe(earlier);
  expect(requireRecordedActiveTurn(signed, managed, undefined)).toBe(managed);
}

const changed = [
  { threadId: 'other' },
  { conversationId: 'other' },
  { requesterId: 'bob' },
  { task: 'native_descendant' },
  { providerId: 'other' },
  { bindingSequence: 41 },
  { bindingSequence: '42' },
  { sharingClass: null },
  { model: 'other' },
  { model: null },
];

/** Reject the whole request when any signed field differs. */
function refusesChangedField(change: (typeof changed)[number])
{
  const recorded = start({ ...bound, ...change });
  const check = requireRecordedActiveTurn.bind(undefined, signed, recorded, undefined);
  expect(check).toThrow(refusal);
}

/** Do not fall back to a less restrictive token when saved claims exist. */
function refusesMissingFields()
{
  const unbound = requireRecordedActiveTurn.bind(undefined, legacy, start(bound), undefined);
  const missing = requireRecordedActiveTurn.bind(undefined, signed, start(original), undefined);
  expect(unbound).toThrow(refusal);
  expect(missing).toThrow(refusal);
}

/** Check the saved source and closure before interpreting any event payload. */
function checksStatusFirst()
{
  const malformed = start(bound);
  const foreign = start(bound, 'computer');
  damageEventData(malformed.event, null);
  damageEventData(foreign.event, null);
  const check = requireRecordedActiveTurn.bind(undefined, signed);
  expect(check.bind(undefined, undefined, undefined)).toThrow(refusal);
  expect(check.bind(undefined, malformed, { sequence: 2 })).toThrow(refusal);
  expect(check.bind(undefined, foreign, undefined)).toThrow(refusal);
  expect(check.bind(undefined, malformed, undefined)).toThrow(z.ZodError);
}

it('returns the matching saved start, including one without a model', acceptsMatchingStart);
it.each(changed)('refuses a changed signed field %j', refusesChangedField);
it('refuses a provider or sharing claim present on one side only', refusesMissingFields);
it('refuses inactive turns before decoding the saved data', checksStatusFirst);
