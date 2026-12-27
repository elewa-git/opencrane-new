/** @file Keep access checks bounded while participants and assistants add messages. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { expect, it } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { wireSubject } from '@opencrane/event-store/contract';
import { conversations } from '@opencrane/projections/conversations';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { viewAccess } from '@opencrane/computers-viewing/access';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';

import {
  ActorId, SessionFrame, SessionContext, SharedEvent, WorkStatus, MessageField,
} from '../../examples.ts';
import {
  memberCarol, serviceTimeoutMs, removalWindowMs,
} from '../../direct/examples.ts';
import { StartWire } from '../../children/wire-examples.ts';
import {
  nativeRequestRefused, shellRequest, declinedRequest,
} from '../../../support/conversations/access/examples.ts';
import { listedFiles } from '../../../support/conversations/access/replies.ts';
import { fixture } from '../../../support/conversations/access/installation.ts';
import { openChatSocket } from '../../../support/conversations/access/socket.ts';
import {
  childSession, seedReadableScreenshot,
} from '../../../support/conversations/access/child-session.ts';

type Fixture = Awaited<ReturnType<typeof fixture>>;

it('lists 160 conversations quickly when most belong to other people',
  manyConversations, 600_000);

/** Check that the page limit applies to chats the caller can actually read. */
async function manyConversations()
{
  const context = await fixture();
  try {
    for (let index = 0; index < 160; index++) {
      const conversationId = `session-${index}`;
      const owner = index < 30 ? ActorId.Alice : ActorId.Bob;

      let data: EventPayload = {
        conversationId, createdBy: owner, mode: SessionContext.Agent, assistantId: 'assistant',
      };
      if (index >= 120) {
        data = {
          conversationId, createdBy: ActorId.Bob, mode: StartWire.Direct, participantIds: [ActorId.Bob,
            memberCarol],
        };
      }
      await context.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, data);
      const encrypted = ({ utterance: 'Private title' });
      const message = {
        conversationId, authorId: owner, authorKind: MessageField.Human,
          contentType: MessageField.Text, ...encrypted,
      };
      await context.append(`conversation-${conversationId}`, SharedEvent.MessagePosted, message, false);
    }
    await context.runner.run(conversations);
    const started = performance.now();
    const response = await context.app.inject({
      url: '/api/conversations?limit=50', headers: context.headers(),
    });
    const elapsed = performance.now() - started;
    assert.equal(response.statusCode, 200);
    assert.equal(chatListSchema.parse(response.json()).rows.length, 30);
    assert.ok(elapsed < 1500);
  } finally {
    await context.close();
  }
}

it('checks the first and last send on a direct chat with 1,500 messages',
  longDirectChatStatus, 600_000);

/** Look up the earliest and latest commands without loading all messages. */
async function longDirectChatStatus()
{
  const context = await fixture();
  try {

    await context.append('conversation-pair', SharedEvent.ConversationCreated, {
      conversationId: 'pair', createdBy: ActorId.Alice, mode: StartWire.Direct,
      participantIds: [ActorId.Alice, ActorId.Bob],
    });
    const encrypted = ({ utterance: 'Hello' });
    for (let index = 0; index < 1500; index++) {
      const data = {
        conversationId: 'pair', authorId: ActorId.Alice, authorKind: MessageField.Human,
        contentType: MessageField.Text, ...encrypted,
      };
      const event = envelope('test', 'conversation-pair', SharedEvent.MessagePosted, data);
      event.id = `message-${index}`;
      event.commandId = event.id;
      event.principal = { id: ActorId.Alice, kind: MessageField.Human };
      await context.nats.connection.request(wireSubject(event.subject), JSON.stringify(event));
    }
    await context.runner.run(conversations);
    for (const commandId of ['message-0', 'message-1499']) {
      const started = performance.now();
      const response = await context.app.inject({
        url: `/api/conversations/pair/changes/${commandId}`, headers: context.headers(),
      });
      assert.equal(response.statusCode, 200);
      const jsonCheck = expect(chatChangeSchema.parse(response.json()));
      jsonCheck.toMatchObject({
        status: WorkStatus.Appended, commandId, type: SharedEvent.MessagePosted,
        projection: { content: 'current', iam: 'current' },
      });
      assert.ok(performance.now() - started < 1500);
    }
  } finally {
    await context.close();
  }
}

// Reuse the verifier's 30 visible sessions and 120 other sessions with three busy replies.
it('lists conversations while three caller sessions stream every 20 ms',
  listDuringStreaming, serviceTimeoutMs);

/** Prepare an active chat alongside the other visible conversations. */
async function seedStreamingList(context: Fixture)
{
  for (let index = 0; index < 150; index++) {
    const conversationId = `session-${index}`;
    const owner = index < 30 ? ActorId.Alice : ActorId.Bob;

    const creation = { conversationId, createdBy: owner,
      mode: SessionContext.Agent, assistantId: 'assistant' };
    await context.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, creation);
    const encrypted = ({ utterance: `Secret ${conversationId}` });
    const message = { conversationId, authorId: owner, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted };
    await context.append(`conversation-${conversationId}`, SharedEvent.MessagePosted, message, false);
  }
  await context.runner.run(conversations);
}

/** Keep the conversation list changing during the read. */
function streamReplies(context: Fixture)
{
  let running = true;
  let sent = 0;

  /** Write assistant updates until the reader finishes checking the list. */
  async function pump(conversationId: string)
  {
    const encrypted = ({ utterance: 'delta' });
    while (running) {
      const data = { conversationId, turnId: SessionFrame.Turn, messageId: 'reply',
        contentType: MessageField.Text, ...encrypted };
      const event = envelope('test', `conversation-${conversationId}`, SharedEvent.MessageDelta, data);
      await context.nats.connection.request(wireSubject(event.subject), JSON.stringify(event));
      sent++;
      await delay(20);
    }
  }
  const conversationIds = ['session-0', 'session-1', 'session-2'];
  const pumps = conversationIds.map(pump);

  /** Stop producing activity and wait for the last update to finish. */
  async function stop()
  {
    running = false;
    await Promise.all(pumps);
    return sent;
  }
  return { stop };
}

/** Check that a busy conversation cannot starve other rows of the list. */
async function listDuringStreaming()
{
  const context = await fixture();
  let streaming: ReturnType<typeof streamReplies> | undefined;
  try {
    await seedStreamingList(context);
    streaming = streamReplies(context);
    await delay(300);
    for (let attempt = 0; attempt < 4; attempt++) {
      const request = { url: '/api/conversations?limit=50', headers: context.headers() };
      const response = await context.app.inject(request);
      assert.equal(response.statusCode, 200);
      const rows = chatListSchema.parse(response.json()).rows;
      assert.equal(rows.length, 30);
      for (const row of rows) {
        const sessionIndex = Number(row.conversationId.slice('session-'.length));
        assert.ok(sessionIndex < 30);
      }
      const bodyCheck = expect(response.body);
      bodyCheck.not.toContain('Secret session-30');
    }
    const streamed = await streaming.stop();
    assert.ok(streamed > 0);
    streaming = undefined;
  } finally {
    await streaming?.stop();
    await context.close();
  }
}

it('keeps reads and access checks bounded with 100,000 messages and a busy conversation',
  privateVolume, 600_000);

/** Check access to a large message table while new events are arriving. */
async function participationVolume(sharedChild = false)
{
  const context = await fixture();
  let stopped = false;
  let streaming: Promise<void> | undefined;
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    let creation: Awaited<ReturnType<typeof childSession>> | undefined;
    let screenshotPath: string | undefined;
    if (sharedChild) {
      creation = await childSession(context, 'volume');
      screenshotPath = await seedReadableScreenshot(context, 'volume');
      client = await openChatSocket(context, 'volume', true, ActorId.Bob);
    } else {
      await context.agentSession('volume');
    }
    await context.append('computer-assistant', SharedEvent.ComputerClaimed, {
      assistantId: 'assistant', computerId: 'desktop', generation: 1, tokenId: 'token:test',
    }, false);
    await context.append('computer-assistant', SharedEvent.ComputerReady, {
      assistantId: 'assistant', computerId: 'desktop', generation: 1, podUid: 'fixture',
    }, false);
    await context.append('conversation-volume', nativeRequestRefused, {
      conversationId: 'volume', turnId: 'busy-turn', nativeRequestId: '19',
      requestKind: shellRequest, outcome: declinedRequest,
    }, false);
    await context.runner.run(conversations);
    const encrypted = ({ utterance: 'Saved history' });
    const previousHead = await context.nats.store.head();
    for (let offset = 0; offset < 100_000; offset += 100) {
      const batch: EventEnvelope[] = [];
      for (let index = offset; index < offset + 100; index++) {
        const data = { conversationId: 'volume', authorId: ActorId.Alice, authorKind: MessageField.Human,
          contentType: MessageField.Text, ...encrypted };
        batch.push(envelope('test', 'conversation-volume', SharedEvent.MessagePosted, data,
          `volume-${index}`));
      }
      await context.nats.seed(batch);
    }
    assert.equal(await context.nats.store.head(), previousHead + 100_000);
    const savedMessage = { conversationId: 'volume', authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted };
    // Seed the matching read table in one batch so this measures reads, not replay speed.
    await context.db.query(`INSERT INTO conversation_feed
      SELECT 'test', 'volume', $1::bigint + position, 'volume-' || (position - 1)::text,
        'message.posted', $2::jsonb, '2026-10-01T00:00:00Z'
      FROM generate_series(1, 100000) AS fixture(position)`,
    [previousHead, JSON.stringify(savedMessage)]);
    const checkpointSql = "UPDATE projection_checkpoints SET sequence = $1" +
      " WHERE name = 'conversations'";
    await context.db.query(checkpointSql,
      [previousHead + 100_000]);
    await context.db.query(`UPDATE projection_checkpoints SET sequence = $1
      WHERE name = 'audit'`, [previousHead + 100_000]);

    /** Start the next update while the list is being read. */
    async function stream()
    {
      while (!stopped) {
        await context.append('conversation-volume', SharedEvent.TurnStarted, {
          conversationId: 'volume', turnId: 'busy-turn', assistantId: 'assistant',
        }, false);
        await delay(20);
      }
    }
    streaming = stream();
    const readerId = sharedChild ? ActorId.Bob : ActorId.Alice;
    for (let attempt = 0; attempt < 3; attempt++) {
      const started = performance.now();
      const response = await context.app.inject({
        url: '/api/conversations/volume/messages', headers: context.headers(readerId),
      });
      assert.equal(response.statusCode, 200, response.body);
      const bodyCheck = expect(response.body);
      bodyCheck.toContain('Hello');
      assert.ok(performance.now() - started < removalWindowMs);
      if (!sharedChild) {
        const desktop = expect(viewAccess(context.options, ActorId.Alice, 'volume'));
        await desktop.resolves.toMatchObject({
          computerId: 'desktop',
        });
      }
      const fileRead = { url: '/api/conversations/volume/files',
        headers: context.headers(readerId) };
      const fileResponse = await context.app.inject(fileRead);
      assert.equal(fileResponse.statusCode, 200, fileResponse.body);
      if (sharedChild) {
        const files = listedFiles.parse(fileResponse.json()).rows;
        const availableFiles = expect(files);
        availableFiles.toContainEqual(expect.objectContaining({
          path: 'uploads/volume/bob-readable/shared.png',
        }));
        const fileDownload = await context.app.inject({
          url: `/api/conversations/volume/${screenshotPath}`,
          headers: context.headers(ActorId.Bob),
        });
        assert.equal(fileDownload.statusCode, 200, fileDownload.body);
        const childCreation = creation;
        if (!childCreation)
          throw new Error('Child creation is missing');
        const approvals = await context.app.inject({
          url: '/api/conversations/volume/approvals', headers: context.headers(ActorId.Bob),
        });
        assert.equal(approvals.statusCode, 200, approvals.body);
        const status = await context.app.inject({
          url: `/api/conversations/volume/changes/${childCreation.id}`,
          headers: context.headers(ActorId.Bob),
        });
        assert.equal(status.statusCode, 200, status.body);
        const socketStatus = { code: client?.closeCode(), reason: client?.closeReason(),
          lastType: client?.received.at(-1)?.type };
        assert.equal(client?.socket.readyState, WebSocket.OPEN, JSON.stringify(socketStatus));
      }
    }
  } finally {
    stopped = true;
    await streaming;
    await client?.close();
    await context.close();
  }
}

/** Run the large history check with access inherited from another chat. */
async function childVolume()
{
  await participationVolume(true);
}
it('keeps child readers available during 100,000 messages and unrelated turn activity',
  childVolume, 600_000);

/** Run the large history check with ordinary participation. */
async function privateVolume()
{
  await participationVolume();
}
