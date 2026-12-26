/** @file Remove private Computer access before waiting for the bridge to shut down. */

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';

import { memoryContextRecordedEventSchema } from '@opencrane/events/memory-context';
import { event } from '@opencrane/event-store/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { conversations } from '@opencrane/projections/conversations';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { databases, until } from '@opencrane/authz/testing';
import { chatHistory } from '@opencrane/conversations/commands';

import { assistantReply, type AssistantReply } from '../../../support/shared-assistant-messages.ts';
import { readSocketMessage } from '../../../support/sockets/socket-inbox.ts';
import { SandboxClient } from '../../../../src/computers/sandbox.ts';
import { watchBridges } from '../../../../src/chat/bridge.ts';
import { computerChannel } from '../../../../../computer/test/support/bridge/channel.ts';
import {
  ActorId, Execution, AssistantKind, SessionFrame, SharedEvent, BridgeCommand,
} from '../../examples.ts';
import {
  aliceChat, aliceTurn, computerStream, computerIdExample, noFailure, assistantIdExample,
  emptyCredential, prepared,
} from '../../../support/bridge/recovery/examples.ts';
import { bridgeTokens, replayFixture } from '../../../support/bridge/recovery/computer.ts';

/** Remove private access before waiting for the remaining Computer reads. */
async function cancelsPrivateWorkBeforeShutdownWaits()
{
  const fixture = await replayFixture([ActorId.Alice], AssistantKind.Team);
  const dbs = await databases();
  const stop = new AbortController();
  const server = createServer();
  const tokens = await bridgeTokens(fixture);
  const releaseRead = Promise.withResolvers<void>();
  const readStarted = Promise.withResolvers<void>();
  const privateClosed = Promise.withResolvers<void>();
  let credential = { value: emptyCredential, expiresAt: 0 };
  let granted = false;
  let executed = 0;

  /** Simulate an isolated Computer request without contacting a model. */
  function rpc(method: string)
  {
    if (method === BridgeCommand.TurnStart)
      executed++;
    return Promise.resolve({ thread: { id: 'thread-alice', ephemeral: true, path: null },
      turn: { id: 'codex-turn' } });
  }

  /** Grant the temporary right to use the private Computer channel. */
  function grant(_thread: string, _chat: string, token: string)
  {
    granted = token !== emptyCredential;
    return Promise.resolve();
  }

  /** Return only the credential currently available to this Computer. */
  function readCredential()
  {
    return credential;
  }

  /** Track access granted to the private Computer channel. */
  function privateSession()
  {
    return Promise.resolve({ rpc, close: privateClosed.resolve, closed: privateClosed.promise });
  }
  const driver = { rpc, grant, credential: readCredential, privateSession,
    journal: `${fixture.directory}/shutdown-reports` };

  /** Resolve the account path used to deliver a private Computer request. */
  function proxyPath(request: import('node:http').IncomingMessage)
  {
    request.url = '/bridge';
  }
  server.on('upgrade', proxyPath);
  const { channel, listen } = computerChannel(driver, server);
  const address = await listen();
  const proxyUrl = `http://127.0.0.1:${address.port}`;
  const computer = { assistantId: assistantIdExample, computerId: computerIdExample, generation: 1 };
  const started = { assistantId: assistantIdExample, computerId: computerIdExample,
    conversationId: ActorId.Alice, turnId: aliceTurn,
    threadId: 'thread-alice', requesterId: ActorId.Alice, task: 'chat_turn',
    payingGroupId: 'personal-default', executionMode: Execution.Restricted };
  await fixture.seed([
    envelope('test', computerStream, SharedEvent.ComputerClaimed, { ...computer, tokenId: 'token:test' }),
    envelope('test', computerStream, SharedEvent.ComputerReady, { ...computer, podUid: 'pod' }),
    envelope('test', computerStream, SharedEvent.ComputerStarted, started),
  ]);
  const db = pgDb(dbs.queue);
  const projection = new ProjectionRunner(db, fixture.store, createLogger('shutdown-test'));
  await projection.initialise(conversations);
  await projection.run(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');

  /** Make the short-lived Computer access available during this test. */
  function installCredential(_computer: string, token: typeof credential)
  {
    credential = token;
    return Promise.resolve();
  }
  const credentialsSpy = vi.spyOn(kube, 'credentials');
  credentialsSpy.mockImplementation(installCredential);
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, kube, proxyUrl, stop.signal);
  let replay: WebSocket | undefined;
  try {
    /** Wait for private work to begin before requesting shutdown. */
    function running()
    {
      return executed === 1;
    }
    await until(running, 5000);
    assert.equal(granted, true);
    const memory = { ...computer, conversationId: ActorId.Alice, turnId: aliceTurn,
      requesterId: ActorId.Alice, threadId: 'thread-alice',
      inputGeneration: 'input', projectionGeneration: '1',
      action: prepared, delivery: null, callDigest: null, dispatchDigest: null,
      additions: [], scopePositions: [], byteCount: 0, hasOmissions: false, reason: noFailure };
    const memoryEvent = { ...event('memory', aliceChat, 'agent.memory_context_recorded'),
      source: 'opencrane-server', data: memory };
    await fixture.seed([memoryContextRecordedEventSchema.parse(memoryEvent)]);
    const head = fixture.store.head.bind(fixture.store);

    /** Suspend the Computer read until the private credential has been removed. */
    async function holdComputerRead(...args: Parameters<typeof head>)
    {
      if (args[0] === computerStream) {
        readStarted.resolve();
        await releaseRead.promise;
      }
      return head(...args);
    }
    const headSpy = vi.spyOn(fixture.store, 'head');
    headSpy.mockImplementation(holdComputerRead);
    await readStarted.promise;

    /** Send a piece of private text from the local Computer channel. */
    function output(text: string)
    {
      channel.notification({ method: 'item/agentMessage/delta', params: {
        threadId: 'thread-alice', itemId: 'reply', delta: text } });
    }
    for (let index = 0; index < 40; index++)
      output('private-before-shutdown');
    stop.abort();

    /** Check that the private session can no longer use its earlier grant. */
    function accessRemoved()
    {
      assert.equal(granted, false);
    }
    await vi.waitFor(accessRemoved);
    output('private-after-shutdown');
    releaseRead.resolve();
    await work;
    vi.restoreAllMocks();
    const frames: AssistantReply[] = [];
    replay = new WebSocket(`${proxyUrl.replace('http:', 'ws:')}/bridge`, {
      headers: { 'x-bridge-token': credential.value } });

    /** Record the validated instruction delivered to this socket. */
    function receive(bytes: Buffer)
    {
      const frame = readSocketMessage(bytes, assistantReply);
      frames.push(frame);
      replay!.send(JSON.stringify({ type: SessionFrame.Ack, sequence: frame.sequence }));
    }
    replay.on('message', receive);
    await once(replay, 'open');
    replay.send(JSON.stringify({ type: SessionFrame.Resume, since: 0 }));

    /** Detect a failure before waiting for further delivery. */
    function failed()
    {
      return frames.some(isFailure);
    }

    /** Recognise a failed turn in the saved report history. */
    function isFailure(frame: AssistantReply)
    {
      return frame.type === SharedEvent.TurnFailed;
    }
    await until(failed, 3000);
    const messagesSent = expect(JSON.stringify(frames));
    messagesSent.not.toMatch(/private-before-shutdown|private-after-shutdown/u);
    assert.equal(executed, 1);
    const saved = await chatHistory(fixture.store, 'test', ActorId.Alice);

    /** Keep only the saved messages that the Computer reported. */
    function reported(row: typeof saved[number])
    {
      return row.event.report !== undefined;
    }
    const reports = saved.filter(reported);
    const recorded = expect(JSON.stringify(reports));
    recorded.not.toMatch(/ciphertext|private-before-shutdown|private-after-shutdown/u);
  } finally {
    releaseRead.resolve();
    stop.abort();
    await work;
    replay?.terminate();
    await channel.close();
    server.close();
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}
it('cancels private work and clears replies before shutdown waits for an unfinished read',
  cancelsPrivateWorkBeforeShutdownWaits);
