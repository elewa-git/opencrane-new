import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { until } from '@opencrane/authz/testing';
import type { CodexRequests } from '../../src/codex/notifications/requests.types.ts';
import { jsonObject, parseJson } from '../../src/json/message.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import { fixture } from './bridge-gate-fixture.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';

const replyText = z.string();

async function stopsWhileReplayingAStreamingReply(piece: string)
{
  const computer = await fixture();
  const saved = new Map<number, JsonObject>();
  const closed = Promise.withResolvers<void>();
  const timers = new Set<NodeJS.Timeout>();
  let streaming = true;
  let pieces = 0;
  let outstanding = 0;
  let outstandingBytes = 0;
  let streamingAtStop = false;
  let stopSent = false;
  const rpc = computer.driver.rpc.bind(computer.driver);
  function replyPiece()
  {
    if (!streaming)
      return;
    pieces++;
    const params = { threadId: 'thread-1', itemId: 'reply', delta: piece };
    const notification = { method: SessionExample.MessageDelta, params };
    computer.channel.notification(notification);
  }
  function modelRpc<Method extends keyof CodexRequests>(
    method: Method, params: CodexRequests[Method],
  )
  {
    if (method === SessionExample.InterruptTurn) {
      streaming = false;
      const turn = { id: 'codex-thread-1', status: SessionExample.Interrupted };
      const completed = { threadId: 'thread-1', turn };
      const notification = { method: SessionExample.FinishTurn, params: completed };
      computer.channel.notification(notification);
    }
    return rpc(method, params);
  }
  computer.driver.rpc = modelRpc;
  let producer: NodeJS.Timeout | undefined;
  try {
    computer.start('first');
    function started()
    {
      return computer.calls.includes('turn/start:thread-1');
    }
    await until(started, 2000);
    computer.socket.terminate();
    await once(computer.socket, 'close');
    // Keep a real journal backlog and continue producing until Stop interrupts the model.
    for (let index = 0; index < 128; index++) replyPiece();
    producer = setInterval(replyPiece, 5);
    computer.pauseAcks();
    const socket = await computer.connect(false);
    function stop()
    {
      streamingAtStop = streaming;
      const frame = { type: BridgeExample.Stop, turnId: 'first', conversationId: 'first' };
      socket.send(JSON.stringify(frame));
    }
    function receive(bytes: Buffer)
    {
      const report = jsonObject(parseJson(bytes.toString()));
      const sequenceValue = report['sequence'];
      if (typeof sequenceValue !== 'number')
        return;
      const sequence = sequenceValue;
      outstanding++;
      outstandingBytes += bytes.length;
      // Match the server's bounded queue, with asynchronous persistence still in progress.
      if (outstanding > 64 || outstandingBytes > 1_048_576) {
        socket.close(1013, 'Report queue limit');
        return;
      }
      function persist()
      {
        timers.delete(timer);
        outstanding--;
        outstandingBytes -= bytes.length;
        if (socket.readyState !== socket.OPEN)
          return;
        saved.set(sequence, report);
        const ack = { type: BridgeExample.Acknowledge, sequence, token: 'fresh', expiresAt: Date.now() + 60_000 };
        socket.send(JSON.stringify(ack));
        if (report['type'] === BridgeExample.Failed)
          closed.resolve();
      }
      const timer = setTimeout(persist, 25);
      timers.add(timer);
      if (!stopSent && report['type'] === BridgeExample.MessageDelta) {
        stopSent = true;
        setTimeout(stop, 10);
      }
    }
    socket.on('message', receive);
    const startedAt = performance.now();
    const resume = { type: BridgeExample.Resume, since: 1 };
    socket.send(JSON.stringify(resume));
    const expired = delay(2000);
    await Promise.race([closed.promise, expired]);
    const activeWhenStopped = expect(streamingAtStop);
    activeWhenStopped.toBe(true);
    const stillStreaming = expect(streaming, 'Stop reaches the model while reports are being saved');
    stillStreaming.toBe(false);
    function isClosure(report: JsonObject)
    {
      return report['type'] === BridgeExample.Failed;
    }
    const savedClosure = expect([...saved.values()].some(isClosure));
    savedClosure.toBe(true);
    const elapsed = expect(performance.now() - startedAt);
    elapsed.toBeLessThan(2000);
    let partial = '';
    for (const report of saved.values()) {
      if (report['type'] === BridgeExample.MessageDelta)
        partial += replyText.parse(report['text']);
    }
    const reply = expect(partial);
    reply.toBe(piece.repeat(pieces));
  } finally {
    clearInterval(producer);
    for (const timer of timers) clearTimeout(timer);
    await computer.close();
  }
}

it.each(['partial ', 'p'.repeat(64_000)])(
  'closes a stopped turn within two seconds while replay and streaming reports arrive',
  stopsWhileReplayingAStreamingReply);
