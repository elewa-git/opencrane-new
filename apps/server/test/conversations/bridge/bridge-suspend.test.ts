import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { assert, expect, it } from 'vitest';
import type { RawData } from 'ws';
import { z } from 'zod';
import { until } from '@opencrane/authz/testing';
import { suspendComputer } from '@opencrane/computers-lifecycle';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { computerFrameSchema } from '@opencrane/conversations-frames';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/event-store/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { openComputerBridge } from '../../../../../tests/fixtures/computer/src/computer-bridge.ts';
import { BridgeExample } from '../../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SessionExample } from '../../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { computerChannel } from '../../../../computer/test/support/bridge/channel.ts';
import { recordReport } from '../../../src/chat/reports/reports.ts';
import {
  AccessRole, AssistantKind, MessageField, SharedEvent, WorkStatus,
} from '../examples.ts';
import { bridgePod } from '../../support/bridge-pod.ts';
import { readSocketMessage } from '../../support/sockets/socket-inbox.ts';

const clusterEnvironment = 'k3d';
const localEnvironment = 'local';
const enabledFlag = '1';

const environments = process.env['BRIDGE_SUSPEND_K3D'] === enabledFlag ? [localEnvironment, clusterEnvironment] : [localEnvironment];
const checkRecovery = it.each(environments);
checkRecovery('recovers scan head 3, message 4, start report 5, suspend 6 after %s replacement and executes exactly once',
  recoverAfterSuspend, 240_000);

async function recoverAfterSuspend(environment: string)
{
  const nats = await natsFixture(), directory = await mkdtemp(`${tmpdir()}/bridge-suspend-`);
  const context = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };
  let sequence = 0;
  async function append(type: string, data = {})
  {
    const event = {
      id: `${type}-${sequence}`,
      commandId: `${type}-${sequence}`,
      type, silo: 'test', subject: 'computer-assistant',
      source: 'opencrane-lifecycle', correlation: {},
      principal: { kind: MessageField.System, id: 'test' },
      time: new Date().toISOString(),
      data: { computerId: context.computerId, assistantId: context.assistantId, ...data },
    };
    const result = await nats.store.append({ event, expectedSequence: sequence });
    if (result.status !== WorkStatus.Appended)
      throw new Error(`Append failed ${type}`);
    sequence = result.sequence;
    return event;
  }
  await append(SharedEvent.ComputerClaimed, { generation: 1, tokenId: 'token:first' });
  const ready = await append(SharedEvent.ComputerReady, { generation: 1, podUid: 'first' });

  await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, {
    id: 'create', conversationId: 'conversation', assistantId: 'assistant'
  });
  assert.strictEqual(await nats.store.head(), 3); // The idle scan saw no message.
  await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, {
    id: 'message', conversationId: 'conversation', text: 'Run once'
  });
  let runs = 0;
  function credential()
  {
    return { value: 'computer', expiresAt: Date.now() + 600_000 };
  }
  function grant()
  {
    return Promise.resolve();
  }
  function rpc(method: string)
  {
    if (method === SessionExample.StartTurn)
      runs++;
    if (method === SessionExample.LoadedThreads)
      return Promise.resolve({ data: [] });
    return Promise.resolve({ thread: { id: 'thread' } });
  }
  const driver = { journal: `${directory}/reports`, credential, grant, rpc };
  const pod = environment === clusterEnvironment ? await bridgePod() : undefined;
  const bridge = computerChannel(driver);
  const { server, listen } = bridge;
  let channel = bridge.channel;
  async function executions()
  {
    return pod ? pod.runs() : runs;
  }
  const address = await listen();
  function connect()
  {
    const url = pod ? pod.url : `http://127.0.0.1:${address.port}`;
    return openComputerBridge(url, 'computer');
  }
  let socket = await connect();
  const input = {
    type: BridgeExample.Turn, id: 'message', conversationId: 'conversation', assistantId: 'assistant',
    text: 'Run once', token: 'unused', expiresAt: Date.now() + 120_000
  };
  try {
    const first = Promise.withResolvers<RawData>();
    socket.once('message', first.resolve);
    const resume = { type: BridgeExample.Resume, since: 0 };
    socket.send(JSON.stringify(resume));
    socket.send(JSON.stringify(input));
    const raw = await first.promise;
    if (!Buffer.isBuffer(raw))
      throw new Error('Missing report');
    const frame = readSocketMessage(raw, computerFrameSchema);
    await recordReport(nats.store, context, frame);
    assert.strictEqual(await nats.store.head(), 5);
    await suspendComputer(nats.store, { ...context, latest: ready });
    assert.strictEqual(await nats.store.head(), 6);
    const denied = expect(turnCommand(nats.store, context, {
      conversationId: 'conversation', turnId: 'message', threadId: 'thread', status: WorkStatus.Started
    }));
    await denied.rejects.toThrow('not ready');
    assert.strictEqual(await executions(), 0);
    socket.terminate();
    await channel.close();
    await pod?.replace(); // Pod replacement retains the journal.
    channel = bridge.restore();
    const actor = new BudgetActor(nats.store, 'test');
    await actor.start(2000, 20000, 'personal-default');
    await nats.store.append({
      expectedSequence: 0,
      event: envelope('test', 'assistant-assistant', SharedEvent.AssistantCreated, {
        assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal
      })
    });
    const joined = envelope('test', 'member-alice', SharedEvent.MemberJoined, {
      memberId: 'alice', role: AccessRole.Member, email: 'alice@example.test',
      displayName: 'Alice', invitationId: 'invite-alice',
    });
    await nats.seed([joined]);
    sequence = 6;
    await append('computer.resumed', { generation: 1, tokenId: 'token:second' });
    const replacement = await append(SharedEvent.ComputerReady, { generation: 1, podUid: 'second' });
    socket = await connect();
    const reports: string[] = [];
    const reportSchema = z.object({ type: z.string(), sequence: z.number() });
    function receive(bytes: RawData)
    {
      if (!Buffer.isBuffer(bytes))
        throw new Error('Missing report');

      const report = readSocketMessage(bytes, reportSchema);
      reports.push(report.type);
      socket.send(JSON.stringify({
        type: BridgeExample.Acknowledge, sequence: report.sequence, token: 'fresh', expiresAt: Date.now() + 120_000
      }));
    }
    socket.on('message', receive);
    await turnCommand(nats.store, context, {
      conversationId: 'conversation', turnId: 'message', threadId: 'thread', status: WorkStatus.Started
    });
    await suspendComputer(nats.store, { ...context, latest: replacement });
    const computerEvents: StoredEvent[] = [];
    for await (const row of nats.store.readStream('computer-assistant'))
      computerEvents.push(row);
    assert.strictEqual(computerEvents.at(-1)?.event.type, SharedEvent.ComputerStarted);
    socket.send(JSON.stringify({ type: BridgeExample.Resume, since: 1 }));
    socket.send(JSON.stringify(input));
    async function failedOrStarted()
    {
      return reports.includes(BridgeExample.Failed) || await executions() > 0;
    }
    await until(failedOrStarted, 5000);
    assert.notInclude(reports, BridgeExample.Failed);
    assert.strictEqual(await executions(), 1);
    socket.send(JSON.stringify(input));
    if (pod)
      await pod.complete();
    else
      channel.notification({
        method: SessionExample.FinishTurn, params: { threadId: 'thread', turn: { status: SessionExample.Completed } }
      });
    function completed()
    {
      return reports.includes(BridgeExample.Completed);
    }
    await until(completed);
    assert.strictEqual(await executions(), 1);
    const history = await chatHistory(nats.store, 'test', 'conversation');
    function failed(row: typeof history[number])
    {
      return row.event.type === BridgeExample.Failed;
    }
    assert.strictEqual(history.some(failed), false);
  } finally {
    socket.terminate();
    await channel.close();
    server.close();
    await pod?.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}
