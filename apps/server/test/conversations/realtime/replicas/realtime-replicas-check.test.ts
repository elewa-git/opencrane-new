/** @file Reject reused readers, corrupt update sequences and unsafe reconnect responses. */

import assert from 'node:assert/strict';
import { it } from 'vitest';

import { ActorId, SessionFrame } from '../../examples.ts';
import { MemberExample } from './support/examples.ts';
import {
  checkClosure, checkDelivery, checkReplicas,
} from './realtime-replicas-check.ts';
import type { Delivery } from './support/replicas.types.ts';

const first = { pid: 101, port: 8001 };
const second = { pid: 102, port: 8002 };
const alice: Delivery = { type: MemberExample.Record, memberId: ActorId.Alice, position: 2, generation: 0 };
const bob: Delivery = { type: MemberExample.Record, memberId: ActorId.Bob, position: 4, generation: 0 };
const refused: Delivery = { type: SessionFrame.Refused, position: 0, generation: 0 };
const resync: Delivery = { type: MemberExample.Reset, position: 0, generation: 1 };
const expected = [alice, bob];

/** Accept position gaps caused by unrelated conversation events. */
function acceptsValidEvidence()
{
  checkReplicas(first, second);
  checkDelivery(expected, expected);
  checkClosure([refused], 1008, 1008, SessionFrame.Refused);
  checkClosure([resync], 1013, 1013, MemberExample.Reset);
}
it('accepts distinct processes, ordered delivery with numeric gaps and safe closure',
  acceptsValidEvidence);

/** Detect a second reference to the same process. */
function rejectsRepeatedProcess()
{

  /** Exercise the invalid evidence and require the checker to reject it. */
  function check()
  {
    checkReplicas(first, { ...second, pid: first.pid });
  }
  assert.throws(check);
}
it('rejects one process presented as two servers', rejectsRepeatedProcess);

/** Detect two process records that share one listener. */
function rejectsRepeatedPort()
{

  /** Exercise the invalid evidence and require the checker to reject it. */
  function check()
  {
    checkReplicas(first, { ...second, port: first.port });
  }
  assert.throws(check);
}
it('rejects two identities using one port', rejectsRepeatedPort);

const corruptDeliveries = [
  [alice], [alice, alice, bob], [bob, alice],
  [alice, { ...bob, generation: 1 }], [alice, { ...bob, position: 5 }],
  [alice, { ...bob, memberId: 'other' }],
];

/** Detect missed, duplicated and out-of-order updates. */
function rejectsBadDelivery(actual: Delivery[])
{

  /** Exercise the invalid evidence and require the checker to reject it. */
  function check()
  {
    checkDelivery(actual, expected);
  }
  assert.throws(check);
}
it.each(corruptDeliveries.map(asCase))('rejects missing, duplicate or changed delivery %#',
  rejectsBadDelivery);

/** Keep each sequence of updates together as one test case. */
function asCase(delivery: Delivery[]): [Delivery[]]
{
  return [delivery];
}

/** Reject private records returned instead of a reset. */
function rejectsStaleGeneration()
{

  /** Exercise the invalid evidence and require the checker to reject it. */
  function check()
  {
    checkClosure([bob], 1013, 1013, MemberExample.Reset);
  }
  assert.throws(check);
}
it('rejects protected delivery instead of a stale-generation reset', rejectsStaleGeneration);

/** Reject private data even when the expected refusal is present. */
function rejectsLeak(messages: Delivery[])
{

  /** Exercise the invalid evidence and require the checker to reject it. */
  function check()
  {
    checkClosure(messages, 1008, 1008, SessionFrame.Refused);
  }
  assert.throws(check);
}
it.each([[refused, bob], [bob, refused]].map(asCase))(
  'rejects protected records around refusal %#', rejectsLeak);

/** Detect a normal shutdown after an access refusal. */
function rejectsWrongClosure()
{

  /** Exercise the invalid evidence and require the checker to reject it. */
  function check()
  {
    checkClosure([refused], 1000, 1008, SessionFrame.Refused);
  }
  assert.throws(check);
}
it('rejects an incorrect close outcome', rejectsWrongClosure);

const staleResets: Delivery[][] = [
  [resync, bob], [bob, resync],
  [{ ...resync, generation: 0 }],
  [{ ...resync, position: 9 }],
  [{ ...resync, memberId: 'foreign' }],
  [{ type: SessionFrame.Ready, position: 0, generation: 1 }],
];

/** Detect extra fields or replies alongside a reset. */
function rejectsUnsafeReset(messages: Delivery[])
{

  /** Exercise the invalid evidence and require the checker to reject it. */
  function check()
  {
    checkClosure(messages, 1013, 1013, MemberExample.Reset, 1);
  }
  assert.throws(check);
}
it.each(staleResets.map(asCase))(
  'rejects a foreign record or stale generation during reset %#', rejectsUnsafeReset);

/** Verify that a reset contains only the required cursor fields. */
function checksExactReset()
{
  checkClosure([resync], 1013, 1013, MemberExample.Reset, 1);
  function wrongCode()
  {
    checkClosure([resync], 1008, 1013, MemberExample.Reset, 1);
  }
  assert.throws(wrongCode);
}
it('requires the current generation and retry close code', checksExactReset);
