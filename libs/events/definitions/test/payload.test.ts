/** @file Check what callers may hand to the event catalogue for validation. */
import { expectTypeOf, it } from 'vitest';
import type { EventDefinition, EventPayload } from '../src/definition.types.ts';

/** Permit nested records and optional fields before the named event checks their meaning. */
function acceptCommandFields()
{
  const roles = ['owner', 'member'] as const;
  const command = {
    roles, charges: [{ amountCents: 12 }], accepted: true, previous: null, note: undefined,
  };
  const input = expectTypeOf(command);
  input.toExtend<EventPayload>();
  const catalogueExample = expectTypeOf<EventDefinition['example']>();
  catalogueExample.toExtend<EventPayload>();
}

/** Reject values that cannot be stored as an object with plain data fields. */
function rejectRuntimeObjects()
{
  const scalar = expectTypeOf<string>();
  const list = expectTypeOf<string[]>();
  const callback = expectTypeOf<{ run: () => void }>();
  const timestamp = expectTypeOf<{ details: { time: Date } }>();
  const counter = expectTypeOf<{ count: bigint }>();
  scalar.not.toExtend<EventPayload>();
  list.not.toExtend<EventPayload>();
  callback.not.toExtend<EventPayload>();
  timestamp.not.toExtend<EventPayload>();
  counter.not.toExtend<EventPayload>();
}

it('accepts command fields before event validation', acceptCommandFields);
it('rejects non-record inputs and runtime objects in an event', rejectRuntimeObjects);
