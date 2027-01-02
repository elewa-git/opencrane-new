/** @file Open a Computer connection to test renewal of a turn with loaded facts. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import { z } from 'zod';

import { envelope } from '@opencrane/event-store/model-event';
import { until } from '@opencrane/authz-fixture';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { connectBridge } from '../../../../src/chat/bridge.ts';
import { ActorId, SharedEvent, MessageField, Execution } from '../../../conversations/examples.ts';
import { MemoryStream, MemoryExample } from '../../../memory/mcp/examples.ts';
import { DispatchExample } from './examples.ts';
import { setup } from './installation.ts';

/** Connect a test Computer and request renewal on its open thread. */
export async function renewalBridge(store = setup.nats.store, withBinding = true)
{
  const message = { conversationId: MemoryExample.Conversation, authorId: ActorId.Alice,
    authorKind: MessageField.Human,
    contentType: MessageField.Text, ...({ utterance: 'Continue' }) };
  const event = envelope(MemoryExample.Silo, MemoryStream.Conversation, 'message.posted', message,
    MemoryExample.Turn);
  await setup.nats.seed([event]);
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  if (typeof address === 'string' || !address)
    throw new Error('Bridge address unavailable');
  const connected = Promise.withResolvers<WebSocket>();
  const messages: z.infer<typeof messageObjectSchema>[] = [];

  /** Parse a report from the bridge before exposing it to the test. */
  function receive(raw: RawData)
  {
    if (!Buffer.isBuffer(raw))
      throw new Error('Unexpected bridge message');
    const report = messageObjectSchema.parse(JSON.parse(raw.toString()));
    messages.push(report);
  }

  /** Record incoming reports before acknowledging the connection. */
  function connectPeer(peer: WebSocket)
  {
    peer.on('message', receive);
    connected.resolve(peer);
  }
  server.on('connection', connectPeer);
  const options: Parameters<typeof connectBridge>[0] = { silo: MemoryExample.Silo, store };
  if (withBinding)
    options.binding = setup.binding;
  const input = { computerId: MemoryExample.Computer, assistantId: MemoryExample.Assistant,
    bearer: 'fixture',
    url: `ws://127.0.0.1:${address.port}` };
  const link = await connectBridge(options, input, setup.tokens);
  const peer = await connected.promise;

  /** Wait for the bridge to send its first message. */
  function resumed()
  {
    return messages.length > 0;
  }
  await until(resumed);

  /** Send one report and wait for the bridge to acknowledge it. */
  async function exchange(sequence: number)
  {
    const count = messages.length;
    const report = { sequence, previousSequence: sequence - 1, conversationId: MemoryExample.Conversation,
      turnId: MemoryExample.Turn, assistantId: MemoryExample.Assistant, type: SharedEvent.TurnStarted,
      threadId: 'thread', executionMode: Execution.Restricted };
    peer.send(JSON.stringify(report));

    /** Stop waiting for the acknowledgement if the connection has closed. */
    function replied()
    {
      return messages.length > count || link.socket.readyState === 3;
    }
    await until(replied, 5000);
    assert.equal(link.socket.readyState, link.socket.OPEN);
    return messages.at(-1);
  }

  /** Release both ends of the test connection. */
  async function closeBridge()
  {
    link.socket.terminate();
    await link.settled();
    for (const socket of server.clients)
      socket.terminate();
    server.close();
    await once(server, DispatchExample.Close);
  }
  return { exchange, close: closeBridge };
}
