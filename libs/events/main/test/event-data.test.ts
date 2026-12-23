import { expect, test } from 'vitest';
import { data } from '../src/index.ts';

function readsObjectFields() {
  const payload = { amountCents: 300, details: { reported: true }, values: [1, 2] };
  expect(data({ data: payload })).toEqual(payload);
}

test('reads existing object fields without requiring a domain-specific shape', readsObjectFields);

function rejectsNonRecord(payload: unknown) {
  function read() {
    return data({ data: payload });
  }
  expect(read).toThrow();
}

test.each([null, undefined, 1, 'text', false, []])('refuses a non-record payload %j', rejectsNonRecord);
