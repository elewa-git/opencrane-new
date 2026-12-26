/** @file Set up a parent conversation and request a child assistant through Server. */

import { generateKeyPairSync } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import { chatHistory } from '@opencrane/conversations/commands';

import { buildServer } from '../../../../src/server.ts';
import { childFixture } from './child-fixture.ts';
import { ActorId, AssistantKind, HttpMethod, MessageField, SessionContext, SharedEvent, SigningFormat }
  from '../../../conversations/examples.ts';
import { ChatAccess, ChildEvent } from '../../../conversations/children/wire-examples.ts';

/** Authorise Alice to request a side conversation and issue its signed turn. */
export async function summonFixture(nats?: Parameters<typeof childFixture>[0])
{
  const context = await childFixture(nats);
  for (const teamId of ['owners', 'payer']) {
    await context.append(`team-${teamId}`, 'team.created',
      { teamId, name: teamId, createdBy: ActorId.Alice });
    await context.append(`team-${teamId}`, 'team.member_added',
      { teamId, memberId: ActorId.Alice, addedBy: ActorId.Alice });
  }
  for (const assistantId of ['helper', 'other-helper']) {
    await context.append(`assistant-${assistantId}`, 'assistant.created',
      { assistantId, ownerId: 'owners', kind: AssistantKind.Team, payingGroupId: 'payer' });
  }
  const keyOptions = { namedCurve: 'P-256',
    privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' } } as const;
  const key = generateKeyPairSync('ec', keyOptions);
  const privateKeyPath = `${dirname(context.nats.env().NATS_CA_FILE)}/signing.pem`;
  await writeFile(privateKeyPath, key.privateKey, { mode: 0o600 });
  const tokens = await tokenIssuer({ privateKeyPath, issuer: 'https://child.test/' });
  let app = context.app;
  let counter = 0;

  /** Save a source message and the identifiers needed to request a side conversation. */
  async function parent(mode: string = ChatAccess.Group, authorId: string = ActorId.Alice)
  {
    const conversationId = `parent-${++counter}`;
    let data: EventPayload = { conversationId, mode, createdBy: ActorId.Alice,
      participantIds: [ActorId.Alice, ActorId.Bob] };
    if (mode === SessionContext.Agent) {
      data = { conversationId, mode, createdBy: ActorId.Alice, assistantId: 'helper' };
    }
    await context.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, data);

    const encrypted = ({ utterance: '@Assistant source canary' });
    const source = await context.append(`conversation-${conversationId}`, SharedEvent.MessagePosted,
      { conversationId, authorId, authorKind: MessageField.Human, contentType: MessageField.Text, ...encrypted }, false);
    // Tests add or replace identities to verify that a guessed participant is refused.
    const participantIds: string[] = [ActorId.Alice, ActorId.Bob];
    return { conversationId, requestId: `request-${counter}`, sourceMessageId: source.id,
      assistantId: 'helper', participantIds };
  }

  /** Act as the specified member when reading a result or submitting a command. */
  function request(parent: string, path: string, payload?: object, memberId: string = ActorId.Alice)
  {
    const options = { method: payload ? HttpMethod.Write : HttpMethod.Read,
      url: `/api/conversations/${parent}/${path}`, headers: context.headers(memberId),
      ...(payload === undefined ? {} : { payload }) };
    return app.inject(options);
  }

  /** Decode the original request using its saved event contract. */
  async function intent(parent: string)
  {
    const rows = await chatHistory(context.nats.store, 'test', parent);
    /** Identify the recorded request among the parent chat events. */
    function isIntent(row: typeof rows[number])
    {
      return row.event.type === ChildEvent.Requested;
    }
    return childRequestedDataSchema.parse(rows.find(isIntent)?.event.data);
  }

  /** Reopen the same chat against the existing saved events. */
  async function restart()
  {
    await app.close();
    app = buildServer(context.config, { chat: context.options });
  }

  /** Release the active listener and the original test services. */
  async function close()
  {
    await app.close();
    await context.close();
  }
  return { ...context, tokens, parent, request, intent, restart, close };
}
