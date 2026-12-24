/** @file Verify that rejecting an individual turn leaves the shared Computer connection open. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { once } from 'node:events';

import { WebSocket } from 'ws';
import { z } from 'zod';
import { expect, vi } from 'vitest';

import { computerTurnStartedDataSchema } from '@opencrane/events/data';
import { tokenIssuer } from '@opencrane/auth';
import { until } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { pgDb } from '@opencrane/projections';

import { bridgeChannel } from '../../../../../computer/test/server.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import {
  assistantReply, type AssistantReply, threadRequest, turnStarted,
} from '../../../support/shared-assistant-messages.ts';
import {
  nats, dbs, auth, directory, chat, append, request,
} from './setup.ts';
import {
  AccessCase, ActorId, AssistantKind, BridgeCommand, Execution, HttpMethod, MessageField,
  SessionContext, SessionFrame, SharedEvent, SigningFormat, WorkStatus,
} from '../../examples.ts';

async function refusesOnlyOneTurn(refusal: string, sharedChild = false)
{
  const prefix = sharedChild ? `admission-child-${refusal}` : `admission-${refusal}`;
  if (!chat)
    throw new Error('Missing chat fixture');
  await append(`team-${prefix}-payer`, 'team.created', {
    teamId: `${prefix}-payer`, name: 'Billing', createdBy: ActorId.Owner,
  });
  for (const member of [ActorId.Alice, ActorId.Bob]) {
    await append(`team-${prefix}-payer`, 'team.member_added', {
      teamId: `${prefix}-payer`, memberId: member, addedBy: ActorId.Owner,
    });
  }
  const assistantId = `team-${prefix}`;
  const computerId = `${prefix}-computer`;
  await append(`assistant-${assistantId}`, 'assistant.created', {
    assistantId, ownerId: sharedChild ? `${prefix}-payer` : AccessCase.Sales,
    kind: AssistantKind.Team, payingGroupId: `${prefix}-payer`,
  });
  await append(`computer-${assistantId}`, 'computer.claimed', {
    assistantId, computerId, generation: 1, tokenId: 'token:test',
  });
  await append(`computer-${assistantId}`, 'computer.ready', {
    assistantId, computerId, generation: 1, podUid: 'pod',
  });
  for (const member of [ActorId.Alice, ActorId.Bob]) {
    const conversationId = `${prefix}-${member}`;
    const input = { id: `create-${conversationId}`, conversationId,
      assistantId, payingGroupId: `${prefix}-payer` };
    if (sharedChild && member === ActorId.Alice) {
      await seedClosedChildInput(conversationId, assistantId, `${prefix}-payer`);
      continue;
    }
    assert.equal((await request(HttpMethod.Write, '/api/conversations', input, member)).statusCode, 200);
    const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
    await auth.handler.handle(rows[0]!.event, pgDb(dbs.queue));
    const message = { id: `message-${conversationId}`, text: 'Start work' };
    assert.equal((await request(HttpMethod.Write, `/api/conversations/${conversationId}/messages`,
      message, member)).statusCode, 200);
  }
  if (refusal === AccessCase.Payer) {
    await append(`team-${prefix}-payer`, 'team.member_removed', {
      teamId: `${prefix}-payer`, memberId: ActorId.Alice, removedBy: ActorId.Owner,
    });
  } else {
    await append(`${refusal}-${prefix}-alice`, 'conversation.closed', {
      conversationId: `${prefix}-alice`, closedBy: ActorId.Alice,
    });
  }
  const server = createServer();
  const executedThreads: string[] = [];
  let threadCount = 0;
  function rpc<Params>(method: string, params: Params)
  {
    if (method === BridgeCommand.ThreadStart) {
      threadCount++;
      return Promise.resolve({ thread: { id: `${prefix}-thread-${threadCount}`,
        ephemeral: true, path: null, environments: [] } });
    }
    if (method === BridgeCommand.TurnStart) {
      const input = threadRequest.parse(params);
      executedThreads.push(input.threadId);
    }
    return Promise.resolve({});
  }
  async function grant()
  {}
  function credential()
  {
    return { value: 'test-computer', expiresAt: Date.now() + 120_000 };
  }
  function privateSession()
  {
    return Promise.resolve({ rpc, close()
    {}, closed: new Promise<void>(function pending()
    {}) });
  }
  const driver = { rpc, privateSession, grant, credential, journal: `${directory}/${prefix}-reports` };
  const channel = bridgeChannel(server, driver);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing computer port');
  const key = generateKeyPairSync('ec', { namedCurve: 'P-256',
    privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' } });
  const keyPath = `${directory}/${prefix}-key.pem`;
  await writeFile(keyPath, key.privateKey, { mode: 0o600 });
  const tokens = await tokenIssuer({ privateKeyPath: keyPath, issuer: 'https://bridge.test/' });
  const connection = { url: `ws://127.0.0.1:${address.port}/bridge`,
    computerId, assistantId, bearer: 'test-computer' };
  const link = await connectBridge(chat, connection, tokens);
  const sent = vi.spyOn(link.socket, 'send');
  function acknowledgements()
  {
    const frames: AssistantReply[] = [];
    for (let index = 0; index < sent.mock.calls.length; index++) {
      const text = z.string();
      const message = text.safeParse(sent.mock.calls[index]![0]);
      if (!message.success)
        continue;
      const frame = assistantReply.parse(JSON.parse(message.data));
      if (frame.type === SessionFrame.Ack)
        frames.push(frame);
    }
    return frames;
  }
  function send(member: string)
  {
    const input = { type: SessionFrame.Turn, id: `message-${prefix}-${member}`,
      conversationId: `${prefix}-${member}`, requesterId: member, assistantId,
      executionMode: Execution.Restricted,
      ...(sharedChild && member === ActorId.Alice ? { sharingClass: 'shared_only' } : {}),
      text: 'Start work', token: 'preparing', expiresAt: Date.now() + 60_000 };
    link.socket.send(JSON.stringify(input));
  }
  async function aliceFailed()
  {
    const rows = await history(nats.store, `conversation-${prefix}-alice`, 'test');
    function isFailed(row: typeof rows[number])
    {
      return row.event.type === SharedEvent.TurnFailed;
    }
    return rows.some(isFailed) || link.socket.readyState !== WebSocket.OPEN;
  }
  function bobExecuted()
  {
    return executedThreads.length > 0 || link.socket.readyState !== WebSocket.OPEN;
  }
  try {
    send(ActorId.Alice);
    await until(aliceFailed);
    assert.equal(link.socket.readyState, WebSocket.OPEN);
    assert.equal(link.rejection, undefined);
    if (sharedChild) {
      function failureAcknowledged()
      {
        return acknowledgements().length === 2;
      }
      await until(failureAcknowledged);
      const acksCheck = expect(acknowledgements());
      acksCheck.toEqual([
        { type: SessionFrame.Ack, sequence: 1, refused: 'Conversation is closed' },
        { type: SessionFrame.Ack, sequence: 2 },
      ]);
      const beforeReplay = await nats.store.head();
      link.socket.send(JSON.stringify({ type: SessionFrame.Resume, since: 1 }));
      function replayAcknowledged()
      {
        return acknowledgements().length === 3;
      }
      await until(replayAcknowledged);
      const thirdAckCheck = expect(acknowledgements()[2]);
      thirdAckCheck.toEqual({ type: SessionFrame.Ack, sequence: 2 });
      assert.equal(await nats.store.head(), beforeReplay);
      assert.equal(link.socket.readyState, WebSocket.OPEN);
    }
    if (refusal === AccessCase.Payer) {
      const stopped = await request(HttpMethod.Write, `/api/conversations/${prefix}-alice/messages`,
        { id: 'stop-unpaid', stopTurnId: `message-${prefix}-alice` }, ActorId.Alice);
      const stoppedStatusCodeCheck = expect(stopped.statusCode, stopped.body);
      stoppedStatusCodeCheck.toBe(200);
    }
    send(ActorId.Bob);
    await until(bobExecuted);
    assert.equal(link.socket.readyState, WebSocket.OPEN);
    const executedThreadsCheck = expect(executedThreads);
    executedThreadsCheck.toEqual([`${prefix}-thread-2`]);
    const lifecycle = await history(nats.store, `computer-${assistantId}`, 'test');
    function failedAlice(row: typeof lifecycle[number])
    {
      const text = z.string();
      const fields = z.object({ turnId: text.optional(), status: text.optional() });
      const data = fields.parse(row.event.data);
      return data.turnId === `message-${prefix}-alice` && data.status === WorkStatus.Failed;
    }
    assert.equal(lifecycle.some(failedAlice), true);
    if (sharedChild) {
      const failures = lifecycle.filter(failedAlice);
      const failuresCheck = expect(failures);
      failuresCheck.toHaveLength(1);
      function startedAlice(row: typeof lifecycle[number])
      {
        if (row.event.type !== turnStarted)
          return false;
        const data = computerTurnStartedDataSchema.parse(row.event.data);
        return data.turnId === `message-${prefix}-alice`;
      }
      assert.equal(lifecycle.some(startedAlice), false);
    }
  } finally {
    sent.mockRestore();
    link.socket.terminate();
    await link.settled();
    await channel.close();
    server.close();
  }
}

async function seedClosedChildInput(conversationId: string, assistantId: string,
  payingGroupId: string)
{

  const created = { conversationId, assistantId, payingGroupId, createdBy: ActorId.Alice,
    mode: SessionContext.Agent, contextKind: SessionContext.Child,
    initialJoins: [{ participantId: ActorId.Alice, parentJoinEventId: 'join', parentJoinPosition: 1 }],
    origin: { parentConversationId: 'parent', sourceMessageId: 'source', sourcePosition: 2,
      intentEventId: 'intent', intentPosition: 3, requestId: conversationId,
      firstInputId: `message-${conversationId}` } };
  await append(`conversation-${conversationId}`, 'conversation.created', created, false);
  const message = { conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human, contentType: MessageField.Text,
    ...({ utterance: 'Start work' }) };
  const row = envelope('test', `conversation-${conversationId}`, SharedEvent.MessagePosted,
    message, `message-${conversationId}`);
  await nats.seed([row]);
}

/** Check a closed side conversation without ending the Computer connection. */
export async function refusesSharedChildWithoutDisconnecting(closeStream: string)
{
  await refusesOnlyOneTurn(closeStream, true);
}

/** Remove the payer before admission and keep the same Computer available for the next user. */
export async function refusesUnpaidTurn()
{
  await refusesOnlyOneTurn(AccessCase.Payer);
}

/** Close one private request while another member still has access to the Computer. */
export async function refusesClosedPrivateTurn(closeStream: string)
{
  await refusesOnlyOneTurn(closeStream);
}
