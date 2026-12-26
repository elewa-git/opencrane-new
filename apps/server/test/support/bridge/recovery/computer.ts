/** @file Connect Server to a local Computer and keep its reported work across restarts. */

import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { WebSocket, WebSocketServer } from 'ws';

import { BudgetActor } from '@opencrane/models/budget-actor';
import { envelope } from '@opencrane/event-store/model-event';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { natsFixture } from '@opencrane/event-store/testing';
import { chatCommand } from '@opencrane/conversations/commands';

import { assistantReply } from '../../shared-assistant-messages.ts';
import { socketInbox } from '../../sockets/socket-inbox.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import {
  ActorId, AccessRole, AssistantKind, SessionContext, SharedEvent, MessageField,
  SigningFormat,
} from '../../../conversations/examples.ts';
import {
  assistantStream, computerIdExample, assistantIdExample, dailyCeilingCents,
  ceilingCents,
} from './examples.ts';

/** Write a private key for this installation and issue short-lived turn credentials. */
export async function bridgeTokens(fixture: Pick<Awaited<ReturnType<typeof replayFixture>>, 'directory'>)
{
  const keyOptions = {
    namedCurve: 'P-256',
    privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' },
  } as const;
  const key = generateKeyPairSync('ec', keyOptions);
  const privateKeyPath = `${fixture.directory}/key.pem`;
  await writeFile(privateKeyPath, key.privateKey, { mode: 0o600 });
  const options = { privateKeyPath, issuer: 'https://bridge.test/' };
  return tokenIssuer(options);
}

type Owner = typeof AssistantKind[keyof typeof AssistantKind];

/** Start a local Computer channel and keep the saved chat events across reconnects. */
export async function replayFixture(
  conversationIds: readonly string[] = [ActorId.Alice, ActorId.Bob],
  kind: Owner = AssistantKind.Personal,
)
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/bridge-replay-`);
  const budget = new BudgetActor(nats.store, 'test');
  await budget.start(dailyCeilingCents, ceilingCents, 'personal-default');
  const assistant = { assistantId: assistantIdExample, ownerId: ActorId.Alice, kind };
  const createdAssistant = envelope('test', assistantStream, SharedEvent.AssistantCreated, assistant);
  await nats.store.append({ expectedSequence: 0, event: createdAssistant });
  const server = createServer();
  const wss = new WebSocketServer({ server });
  const context = { silo: 'test', computerId: computerIdExample, assistantId: assistantIdExample };
  for (const conversationId of conversationIds) {
    const joined = envelope('test', `member-${conversationId}`, SharedEvent.MemberJoined, {
      memberId: conversationId, email: `${conversationId}@example.test`,
      displayName: conversationId, role: AccessRole.Member, invitationId: `invite-${conversationId}`,
    });
    await nats.seed([joined]);

    if (kind === AssistantKind.Team) {
      const created = { conversationId, assistantId: assistantIdExample, createdBy: conversationId,
        mode: SessionContext.Agent, payingGroupId: 'personal-default' };
      await nats.seed([envelope('test', `conversation-${conversationId}`,
        SharedEvent.ConversationCreated, created)]);
    } else {
      const owner = { silo: 'test', memberId: conversationId };
      const creation = { id: `create-${conversationId}`, conversationId, assistantId: assistantIdExample };
      await chatCommand(nats.store, owner, creation);
    }
    if (kind === AssistantKind.Team) {
      const data = { conversationId, authorId: conversationId, authorKind: MessageField.Human,
        contentType: MessageField.Text, utterance: 'Hello' };
      const message = envelope('test', `conversation-${conversationId}`, SharedEvent.MessagePosted, data);
      message.id = `message-${conversationId}`;
      await nats.seed([message]);
    } else {
      const owner = { silo: 'test', memberId: conversationId };
      const message = { id: `message-${conversationId}`, conversationId, text: 'Hello' };
      await chatCommand(nats.store, owner, message);
    }
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No port');
  const { frames: messages, receive } = socketInbox(assistantReply);

  /** Record each frame only after the Computer message contract accepts it. */
  function connected(socket: WebSocket)
  {
    socket.on('message', receive);
  }
  wss.on('connection', connected);
  return { ...nats, context, messages, wss, directory, url: `http://127.0.0.1:${address.port}`,
    /** Connect Server and return the Computer socket that receives its instructions. */
    async connect(tokens?: Awaited<ReturnType<typeof tokenIssuer>>)
    {
      const peer = Promise.withResolvers<WebSocket>();
      wss.once('connection', peer.resolve);
      const options = { silo: 'test', store: nats.store };
      const computer = { ...context, url: `ws://127.0.0.1:${address.port}`, bearer: 'test' };
      const link = await connectBridge(options, computer, tokens);
      return { ...link, peer: await peer.promise };
    },
    /** Close both socket endpoints before releasing the temporary installation. */
    async close()
    {
      for (const socket of wss.clients)
        socket.terminate();
      const closed = Promise.withResolvers<void>();

      /** Wait for every connected client to close before removing the installation. */
      function onClosed()
      {
        closed.resolve();
      }
      wss.close(onClosed);
      await closed.promise;
      server.close();
      await nats.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
