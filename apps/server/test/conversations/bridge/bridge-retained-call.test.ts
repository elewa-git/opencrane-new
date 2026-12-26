import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { expect, it } from 'vitest';
import { z } from 'zod';

import { computerFrameSchema } from '@opencrane/conversations-frames';

import { bridgeRetainedCalls } from '../../../src/chat/approvals/bridge-retained-call.ts';

// Check both directions of the socket exchange without importing the production message names.
const computerExample = {
  Read: 'retained_call_read',
  Reply: 'retained_call_status',
} as const;

const readRequest = z.strictObject({
  type: z.literal(computerExample.Read),
  readId: z.string(),
  approvalId: z.string(),
});

const approvalId = 'a'.repeat(64);
const signal = { approvalId, callId: 'native-call',
  turnId: 'turn', conversationId: 'conversation', computerId: 'computer',
  generation: 1, serverId: 'server', connectionId: 'connection',
  toolName: 'write', expiresAt: new Date(Date.now() + 5_000).toISOString() };

function expectNoReference(value: typeof signal | undefined)
{
  const reply = expect(value);
  reply.toBeUndefined();
}

async function matchesOnlyTheRequestedLiveReference()
{
  const server = createServer();
  const peers = new WebSocketServer({ server });
  let omitReceipt = false;
  let includePrivateData = false;

  function answer(socket: WebSocket, bytes: Buffer)
  {
    const text = bytes.toString();
    const request = readRequest.parse(JSON.parse(text));
    if (omitReceipt)
      return;

    const retained = request.approvalId === approvalId ? signal : undefined;
    const invalid = { ...signal, arguments: 'private' };
    const response = {
      type: computerExample.Reply,
      readId: request.readId,
      signal: includePrivateData ? invalid : retained,
    };
    const encoded = JSON.stringify(response);
    socket.send(encoded);
  }

  function connected(socket: WebSocket)
  {
    function receive(bytes: Buffer)
    {
      answer(socket, bytes);
    }
    socket.on('message', receive);
  }

  function receivedFrame(bytes: Buffer)
  {
    const text = bytes.toString();
    return computerFrameSchema.parse(JSON.parse(text));
  }
  peers.on('connection', connected);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing test port');
  const client = new WebSocket(`ws://127.0.0.1:${address.port}`);
  try {
    await once(client, 'open');
    const receipt = bridgeRetainedCalls(client, 'computer', 1);
    function receive(bytes: Buffer)
    {
      const frame = receivedFrame(bytes);
      receipt.receive(frame);
    }
    client.on('message', receive);
    const readers = [receipt.read(approvalId), receipt.read(approvalId)];
    const tabs = await Promise.all(readers);
    const references = expect(tabs);
    references.toEqual([signal, signal]);

    const otherId = 'b'.repeat(64);
    const other = await receipt.read(otherId);
    expectNoReference(other);
    const forgedGeneration = bridgeRetainedCalls(client, 'computer', 2);
    function receiveForged(bytes: Buffer)
    {
      const frame = receivedFrame(bytes);
      forgedGeneration.receive(frame);
    }
    client.on('message', receiveForged);
    const forged = await forgedGeneration.read(approvalId);
    expectNoReference(forged);
    const encoded = JSON.stringify(tabs);
    const visible = expect(encoded);
    visible.not.toContain('arguments');

    includePrivateData = true;
    const invalid = await receipt.read(approvalId);
    expectNoReference(invalid);

    includePrivateData = false;
    omitReceipt = true;
    const missing = await receipt.read(approvalId);
    expectNoReference(missing);
  } finally {
    client.terminate();
    peers.close();
    server.close();
  }
}
it('matches one live retained reference for two readers and loses a missing receipt',
  matchesOnlyTheRequestedLiveReference);
