/** @file Check streaming throughput, Stop latency and report retries on a live bridge. */
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

import { assert, expect, it } from 'vitest';
import { WebSocketServer, type RawData } from 'ws';
import { z } from 'zod';

import { chatCommand } from '@opencrane/conversations/commands';
import { natsFixture } from '@opencrane/event-store/testing';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';

import { connectBridge } from '../../../../src/chat/bridge.ts';
import { recordReport, recordReports, reportPosition } from '../../../../src/chat/reports/reports.ts';

const reportCount = 2700;
const inFlightLimit = 32;
const streamingLimitMs = 10_000;
const stopLimitMs = 2000;
const accessLifetimeMs = 2000;
const accessLatencyMs = 100;
const reportWord = 'word ';
const expectedAcknowledgement = 'ack';

/** Subscribe before connecting so even a fast local handshake wakes the test. */
async function waitForConnection(sockets: WebSocketServer): Promise<void>
{
  await once(sockets, 'connection');
}

async function saveStreamingReports()
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/bridge-throughput-`);

  const server = createServer();
  const sockets = new WebSocketServer({ server });

  const context = { silo: 'test', memberId: 'alice' };
  await chatCommand(nats.store, context,
    { id: 'create-long', conversationId: 'long', assistantId: 'assistant' });
  await chatCommand(nats.store, context,
    { id: 'request-long', conversationId: 'long', text: 'Long reply' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No test port');
  const connection = waitForConnection(sockets);
  const link = await connectBridge({ silo: 'test', store: nats.store }, {
    url: `ws://127.0.0.1:${address.port}`, computerId: 'computer',
    assistantId: 'assistant', bearer: 'test',
  });
  await connection;
  const socket = [...sockets.clients][0]!;
  const finished = Promise.withResolvers<void>();
  let sent = 0;
  let acknowledged = 0;
  const acknowledgement = z.object({ type: z.string() });
  function reportFor(sequence: number, text = reportWord)
  {
    return { sequence, previousSequence: sequence - 1,
      conversationId: 'long', turnId: 'request-long', assistantId: 'assistant',
      type: ComputerReportType.MessageDelta, messageId: 'reply', text };
  }
  function sendReport()
  {
    sent++;
    socket.send(JSON.stringify(reportFor(sent)));
  }
  function receive(raw: RawData)
  {
    if (!Buffer.isBuffer(raw))
      throw new Error('Unexpected test frame');
    const value = acknowledgement.parse(JSON.parse(raw.toString()));
    if (value.type !== expectedAcknowledgement)
      return;
    acknowledged++;
    if (sent < reportCount)
      sendReport();
    if (acknowledged === reportCount)
      finished.resolve();
  }
  socket.on('message', receive);
  function closed(code: number)
  {
    finished.reject(new Error(`Bridge closed with ${code} after ${acknowledged} reports`));
  }
  socket.once('close', closed);
  let appends = 0;
  let stopMs = 0;
  let stopped: ReturnType<typeof chatCommand> | undefined;
  async function checkStopAccess()
  {
    await delay(accessLatencyMs);
    return performance.now() + accessLifetimeMs;
  }
  const append = nats.store.append.bind(nats.store);
  async function timedAppend(...args: Parameters<typeof append>)
  {
    appends++;
    if (appends === 5) {
      const stopStarted = performance.now();
      const stop = { id: 'stop-long', conversationId: 'long', stopTurnId: 'request-long' };
      async function stopWhileStreaming()
      {
        const result = await chatCommand(nats.store, context, stop, checkStopAccess);
        stopMs = performance.now() - stopStarted;
        return result;
      }
      stopped = stopWhileStreaming();
    }
    return append(...args);
  }
  nats.store.append = timedAppend;
  const started = performance.now();
  try {
    // Keep a bounded window like a streaming computer, without overflowing its bridge queue.
    for (let index = 0; index < inFlightLimit; index++)
      sendReport();
    await finished.promise;
    const elapsedMs = performance.now() - started;
    process.stdout.write(`${JSON.stringify({ reports: acknowledged, elapsedMs, stopMs })}\n`);
    assert.strictEqual((await stopped)?.status, 'appended');
    assert.isBelow(elapsedMs, streamingLimitMs);
    assert.isBelow(stopMs, stopLimitMs);
    assert.strictEqual(await reportPosition(nats.store, 'test', 'computer'), reportCount);
    let savedText = '';
    for await (const row of nats.store.readStream('conversation-long')) {
      if (row.event.type === ComputerReportType.MessageDelta) {
        savedText += conversationUtteranceSchema.parse(row.event.data);
      }
    }
    assert.strictEqual(savedText, reportWord.repeat(reportCount));
    const reportContext = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
    const mismatches = [{ turnId: 'other' }, { conversationId: 'other' },
      { assistantId: 'other' }, { messageId: 'other' }, { threadId: 'other' },
      { requesterId: 'other' }, { executionMode: TurnExecutionMode.Restricted }, { previousSequence: 99 }];
    for (const mismatch of mismatches) {
      const values = [reportFor(reportCount + 1), { ...reportFor(reportCount + 2), ...mismatch }];
      const invalidBatchCheck = expect(recordReports(nats.store, reportContext, values));
      await invalidBatchCheck.rejects.toThrow('Report batch mismatch');
    }
    for (const sequence of [1, 12, inFlightLimit - 1, reportCount / 2, reportCount]) {
      assert.strictEqual(await recordReport(nats.store, reportContext, reportFor(sequence)), 'duplicate');
      const changedReportCheck = expect(recordReport(nats.store, reportContext, reportFor(sequence, 'changed')));
      await changedReportCheck.rejects.toThrow('Report sequence reused');
    }
  } finally {
    socket.off('close', closed);
    link.socket.terminate();
    socket.terminate();
    await link.settled();
    sockets.close();
    server.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('saves 2700 streaming reports through the bridge within ten seconds',
  saveStreamingReports, 120_000);
