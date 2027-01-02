/** @file Require a Computer to confirm erasure of a completed private answer after withdrawal. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/observation/socket.ts';
import assert from 'node:assert/strict';
import { WebSocket, type Data } from 'ws';
import { expect, it } from 'vitest';

import { ActorId } from '../../../conversations/examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { PollExample } from '../../../support/memory/delivery/polling/examples.ts';
import {
  computer, link, sessions, frameSchema, readMessage, flush, useDelivery,
  observeFrames,
} from '../../../support/memory/delivery/polling/installation.ts';
import {
  invalidated, poll, otherTurn, completionBeforePoll, completionBeforeDetection,
} from '../../../support/memory/delivery/polling/turns.ts';

useDelivery();

/** Exercise a withdrawal that was already saved at completion. */
async function savedCompletionBeforePoll(replace: boolean)
{
  await completionBeforePoll(replace);
}
it.each([false, true])('clears withdrawn output when completion precedes polling, replacement=%s',
  savedCompletionBeforePoll);

/** Require a receipt for the exact turn before finishing a withdrawal. */
async function retriesUntilClearanceReceipt()
{
  // eslint-disable-next-line @typescript-eslint/unbound-method -- Bind to each sending socket below.
  const send = WebSocket.prototype.send;
  let heldReceipt: string | undefined;
  let deliverReceipt: WebSocket['send'] | undefined;
  let stops = 0;

  /** Keep the first clearance confirmation from reaching the bridge. */
  function holdReceipt(this: WebSocket, data: Data)
  {
    if (typeof data === 'string') {
      const decoded = readMessage(data);
      const frame = frameSchema.parse(decoded);
      if (frame.type === PollExample.Cleared) {
        heldReceipt = data;
        deliverReceipt = send.bind(this);
        return;
      }
      if (frame.type === PollExample.Stop)
        stops++;
    }
    send.call(this, data, {});
  }
  const sendSpy = observeFrames(WebSocket.prototype);
  sendSpy.mockImplementation(holdReceipt);
  await invalidated();
  computer.finish(PollExample.Thread);
  await flush();
  await link.settled();
  await poll();
  assert.equal(stops, 1);
  assert.notEqual(heldReceipt, undefined);
  const wrongThread = { type: PollExample.Cleared, conversationId: ContextExample.ChatId,
    turnId: ContextExample.TurnId, threadId: 'another-thread' };
  deliverReceipt!(JSON.stringify(wrongThread), {});
  await flush();
  await poll();
  assert.equal(stops, 2);
  deliverReceipt!(heldReceipt!, {});
  await flush();
  await poll();
  assert.equal(stops, 2);
  assert.equal(link.rejection, undefined);
}
it('retries completed withdrawal until the exact computer clearance receipt arrives',
  retriesUntilClearanceReceipt);

it.each([false, true])('withdraws a completed reply after detection, replacement=%s',
  completionBeforeDetection);

/** Erase completed output without interrupting another private session. */
async function completedReplyPreservesOther(requesterId: string)
{
  await otherTurn(requesterId);
  await completionBeforePoll(false, true);
  assert.equal(computer.grants.has('thread-2'), true);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain('turn/interrupt:thread-2');
  assert.equal(sessions.length, 2);
}
it.each([ActorId.Alice, ActorId.Bob])('clears a completed reply while %s uses another session',
  completedReplyPreservesOther);
