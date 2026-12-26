import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { expect, it, vi } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';

import { privateOutput } from '../../../../src/chat/live/private-output.ts';

/** Exercise both pending slots before the computer disconnects. */
function privateFrame(sequence: number): Buffer
{
  const frame = {
    type: 'private_reply',
    sequence,
    previousSequence: sequence - 1,
    conversationId: 'conversation',
    turnId: 'turn-' + sequence,
    threadId: 'thread',
    generation: 1,
    inputGeneration: 'input',
    text: 'private',
  };
  return Buffer.from(JSON.stringify(frame));
}

/** A disconnected computer must not start a history read or retain a reply awaiting release. */
async function disconnectsWithPendingReplies()
{
  const nats = await natsFixture();
  const options = { silo: 'test', store: nats.store };
  const computer = { computerId: 'computer', assistantId: 'assistant' };
  const listen = { host: '127.0.0.1', port: 0 };
  const peers = new WebSocketServer(listen);
  let socket: WebSocket | undefined;
  try {
    await once(peers, 'listening');
    const address = peers.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing test port');

    socket = new WebSocket('ws://127.0.0.1:' + address.port);
    await once(socket, 'open');
    const initial = socket.listenerCount('close');
    const output = privateOutput(options, computer, socket);
    output.capture(privateFrame(1));
    output.capture(privateFrame(2));
    const listeners = socket.listenerCount('close') - initial;

    const closed = Promise.withResolvers<number>();
    socket.once('close', closed.resolve);
    socket.terminate();
    await closed.promise;
    const read = vi.spyOn(nats.store, 'readStream');
    await output.release(1, true);
    await output.release(2, true);
    expect(read).not.toHaveBeenCalled();
    expect(socket.listenerCount('close')).toBe(initial);
    expect(listeners).toBe(1);
  } finally {
    socket?.terminate();
    peers.close();
    await nats.close();
  }
}

it('clears both pending replies with one computer close listener', disconnectsWithPendingReplies);
