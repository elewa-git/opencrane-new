/** @file Check directory updates and closures across Server replicas. */

import assert from 'node:assert/strict';

import { SessionFrame } from '../../examples.ts';
import { MemberExample } from './support/examples.ts';
import type { Delivery, Replica } from './support/replicas.types.ts';

/** Require separate processes on separate ports. */
export function checkReplicas(first: Replica, second: Replica): void
{
  assert.ok(first.pid > 0 && second.pid > 0, 'Missing process identity');
  assert.notEqual(first.pid, second.pid, 'Repeated process');
  assert.notEqual(first.port, second.port, 'Repeated port');
}

/** Compare all member updates with the saved changes in the order they occurred. */
export function checkDelivery(actual: Delivery[], expected: Delivery[]): void
{
  const records = actual.filter(isMember);
  assert.deepEqual(records, expected, 'Delivery differs from saved changes');
}

/** Leave connection and access messages out of the member history. */
function isMember(delivery: Delivery)
{
  return delivery.type === MemberExample.Record;
}

/** Refuse any member update during a refused or reset connection. */
export function checkClosure(messages: Delivery[], code: number,
  expectedCode: number, terminal?: typeof SessionFrame.Refused | typeof MemberExample.Reset,
  generation?: number): void
{
  assert.equal(code, expectedCode, 'Unexpected close outcome');
  // Inspect the whole refused attempt, including anything before its terminal reply.
  assert.equal(messages.length, terminal === undefined ? 0 : 1, 'Unexpected delivery');
  if (terminal !== undefined) {
    assert.equal(messages[0]?.type, terminal, 'Missing terminal reply');
  }
  if (generation !== undefined) {
    assert.deepEqual(messages[0], { type: terminal, position: 0, generation },
      'Unexpected reset metadata');
  }
}
