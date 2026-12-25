import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { assert, it } from 'vitest';
import { until } from '@opencrane/authz/testing';
import { bridgeChannel } from '../../../src/bridge/channel.ts';
import type { JsonObject } from '../../../src/json/message.types.ts';
import { BridgeExample } from '../../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { bridgeReport } from '../../support/bridge-examples.ts';
import { SessionExample } from '../../../../../tests/fixtures/computer/src/examples/session-examples.ts';

const threadId = z.string();
const sessionReport = bridgeReport.extend({
  turnId: z.string(),
  threadId: z.optional(z.string()),
});
const privateConversation = 'private';
const switchTurn = 'bob-switch';
const credentialLifetimeMs = 60_000;

async function keepsRequesterContextsSeparate()
{
  const directory = await mkdtemp(`${tmpdir()}/shared-runtime-`);
  const server = createServer();
  const calls: { method: string; params: JsonObject }[] = [];
  const reports: z.output<typeof sessionReport>[] = [];
  let threadCount = 0;
  function rpc(method: string, params: JsonObject)
  {
    calls.push({ method, params });
    if (method === SessionExample.StartThread) {
      threadCount++;
      return Promise.resolve({ thread: { id: `thread-${threadCount}` } });
    }
    if (method === SessionExample.ResumeThread) {
      const id = threadId.parse(params['threadId']);
      return Promise.resolve({ thread: { id } });
    }
    return Promise.resolve({});
  }
  async function grant()
  {
  }
  function credential()
  {
    return { value: 'computer-test', expiresAt: Date.now() + credentialLifetimeMs };
  }
  const driver = { rpc, grant, credential, journal: `${directory}/reports` };
  const channel = bridgeChannel(server, driver);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing port');
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/bridge`, {
    headers: { 'x-bridge-token': 'computer-test' },
  });
  function collect(raw: Buffer)
  {
    const text = raw.toString();
    const report = sessionReport.parse(JSON.parse(text));
    reports.push(report);
    const acknowledgement = { type: BridgeExample.Acknowledge, sequence: report.sequence,
      token: `token-${report.turnId}`, expiresAt: Date.now() + credentialLifetimeMs };
    socket.send(JSON.stringify(acknowledgement));
  }
  socket.on('message', collect);
  function send(requesterId: string, id: string, conversationId = privateConversation)
  {
    const input = { type: BridgeExample.Turn, id, conversationId, requesterId, assistantId: 'shared',
      text: 'Private work', token: 'preparing', expiresAt: Date.now() + credentialLifetimeMs };
    socket.send(JSON.stringify(input));
  }
  function ranTwice()
  {
    function isTurnStart(call: typeof calls[number])
    {
      return call.method === SessionExample.StartTurn;
    }
    return calls.filter(isTurnStart).length === 2;
  }
  try {
    await once(socket, 'open');
    socket.send(JSON.stringify({ type: BridgeExample.Resume, since: 0 }));
    send('alice', 'alice-first');
    send('bob', 'bob-first', 'bob-private');
    await until(ranTwice);
    channel.notification({ method: SessionExample.FinishTurn,
      params: { threadId: 'thread-1', turn: { status: SessionExample.Completed } } });
    channel.notification({ method: SessionExample.FinishTurn,
      params: { threadId: 'thread-2', turn: { status: SessionExample.Completed } } });
    send('bob', switchTurn);
    function hasSwitchedStart()
    {
      function isSwitchedStart(report: typeof reports[number])
      {
        return report.turnId === switchTurn && report.type === BridgeExample.Started;
      }
      return reports.some(isSwitchedStart);
    }
    await until(hasSwitchedStart);
    function isResume(call: typeof calls[number])
    {
      return call.method === SessionExample.ResumeThread;
    }
    const resumed = calls.filter(isResume);
    assert.isEmpty(resumed);
    assert.strictEqual(threadCount, 3);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
}
it('overlaps private sessions and never resumes the previous requester when identity changes',
  keepsRequesterContextsSeparate);
