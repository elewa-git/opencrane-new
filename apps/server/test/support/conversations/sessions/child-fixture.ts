/** @file Build a child turn and its parent conversation for bridge and recovery tests. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Client } from 'minio/dist/esm/minio.mjs';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { auditTrail } from '@opencrane/projections-audit-history';
import { members } from '@opencrane/projections-people-members';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { files } from '@opencrane/projections-files';
import { pgDb, connectMemberFeed } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { envelope } from '@opencrane/event-store/model-event';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import type { ChildSessionOptions } from './child-fixture.types.ts';
import type { ChatOptions } from '../../../../src/chat/options.ts';
import { buildServer } from '../../../../src/server.ts';
import { AccessRole, ActorId, AssistantKind, MessageField, SessionContext, SharedEvent }
  from '../../../conversations/examples.ts';
import { ChatAccess, Conversation } from '../../../conversations/children/wire-examples.ts';

/** Start the services needed to check access to a shared side conversation. */
export async function childFixture(existingNats?: Awaited<ReturnType<typeof natsFixture>>)
{
  const nats = existingNats ?? await natsFixture();
  const dbs = await databases();
  const fga = await openfga();
  const directory = await mkdtemp(`${tmpdir()}/child-participants-`);
  const config = { ...testAuthConfig(), expectedOrgId: 'org-test' };
  const binding = await createStore(fga.apiUrl, 'test');
  const db = pgDb(dbs.queue);
  const auth = memberAuthorisation(binding);

  const runner = new ProjectionRunner(db, nats.store, createLogger('review'));
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const options: ChatOptions = { silo: 'test', store: nats.store, db, binding, feed };
  const objects = new Client({ endPoint: '127.0.0.1' });

  /** Fail if a read tries to submit a file to the scanner. */
  function unusedScan(): Promise<never>
  {
    throw new Error('Reads must not scan a file');
  }
  const services = { ...options, objects, scan: unusedScan };
  const app = buildServer(config, { chat: options, memberReads: options, files: services });

  /** Seed saved membership and optionally apply its access change immediately. */
  async function append(subject: string, type: string, data: EventPayload, iam = true)
  {
    const event = envelope('test', subject, type, data);
    let actorId: string = ActorId.Alice;
    if (type === SharedEvent.MemberJoined)
      actorId = subject.slice('member-'.length);
    event.principal = { id: actorId, kind: MessageField.Human };
    // Seed saved history, including old participant subjects that commands now refuse.
    const savedHistory = [event];
    await nats.seed(savedHistory);
    if (iam)
      await auth.handler.handle(event, db);
    return event;
  }
  for (const memberId of [ActorId.Alice, ActorId.Bob]) {
    await append(`member-${memberId}`, SharedEvent.MemberInvited, {
      memberId, invitationId: `invite-${memberId}`, email: `${memberId}@example.test`,
      role: AccessRole.Member, invitedBy: ActorId.Owner,
      invitedIdentity: { issuer: config.issuerUrl, sub: memberId },
    }, false);
    await append(`member-${memberId}`, SharedEvent.MemberJoined, {
      memberId, invitationId: `invite-${memberId}`, email: `${memberId}@example.test`,
      displayName: memberId, role: AccessRole.Member,
    });
  }
  await append('assistant-assistant', SharedEvent.AssistantCreated, {
    assistantId: 'assistant', ownerId: ActorId.Alice, kind: AssistantKind.Personal,
  });
  for (const projection of [members, conversations, computers, files, auditTrail]) {
    await runner.initialise(projection);
    await runner.run(projection);
  }

  /** Issue a short-lived session for the requested test member. */
  function headers(memberId: string = ActorId.Alice)
  {
    const session = {
      sub: memberId, orgId: 'org-test', roles: [],
      authTime: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 600,
    };
    return {
      origin: new URL(config.redirectUri).origin,
      cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    };
  }

  /** Stop the app and release its test services and files. */
  async function close()
  {
    await app.close();
    await feed.close();
    await nats.close();
    await dbs.close();
    await fga.close();
    await rm(directory, { recursive: true, force: true });
  }
  return { app, nats, db, runner, headers, append, close,
    config, options, objects, feed, fga, auth, directory,
    databaseUrl: dbs.queue.options.connectionString! };
}

/** Save the parent and side conversation with the requested source visibility. */
export async function childSession(context: Awaited<ReturnType<typeof childFixture>>,
  conversationId: string = Conversation.Child, options: ChildSessionOptions = {})
{
  const parentData = { conversationId: Conversation.Parent, createdBy: ActorId.Alice, mode: ChatAccess.Group,
    participantIds: [ActorId.Alice, ActorId.Bob] };
  const parent = await context.append('conversation-parent', SharedEvent.ConversationCreated, parentData);
  const parentJoinPosition = await context.nats.store.head('conversation-parent');
  let sourceMessageId = 'hidden-source';
  let sourcePosition = parentJoinPosition + 1;
  if (options.parentSource) {

    const encrypted = ({ utterance: 'The parent source message' });
    const sourceData = { conversationId: Conversation.Parent, authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted };
    const source = await context.append('conversation-parent', SharedEvent.MessagePosted, sourceData, false);
    sourceMessageId = source.id;
    sourcePosition = await context.nats.store.head('conversation-parent');
  }
  const teamData = { teamId: 'child-team', name: 'Child assistant', createdBy: ActorId.Alice };
  await context.append('team-child-team', 'team.created', teamData);
  const assistantData = { assistantId: 'child-assistant', kind: AssistantKind.Team, ownerId: 'child-team',
    payingGroupId: 'child-team' };
  await context.append('assistant-child-assistant', SharedEvent.AssistantCreated, assistantData);

  const initialJoins: {
    participantId: string;
    parentJoinEventId: string;
    parentJoinPosition: number;
  }[] = [];
  for (const participantId of [ActorId.Alice, ActorId.Bob]) {
    const join = { participantId, parentJoinEventId: parent.id, parentJoinPosition };
    initialJoins.push(join);
  }
  const childData = {
    conversationId, createdBy: ActorId.Alice, mode: SessionContext.Agent, contextKind: SessionContext.Child,
    assistantId: 'child-assistant', payingGroupId: 'child-team', initialJoins,
    origin: { parentConversationId: 'parent', sourceMessageId,
      sourcePosition, intentEventId: 'hidden-intent',
      intentPosition: parentJoinPosition + 2, requestId: 'hidden-request',
      firstInputId: 'hidden-input' },
  };
  const creation = await context.append(`conversation-${conversationId}`,
    SharedEvent.ConversationCreated, childData);
  const encrypted = ({ utterance: 'Hello shared history' });
  const messageData = { conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, ...encrypted };
  await context.append(`conversation-${conversationId}`, SharedEvent.MessagePosted, messageData, false);
  await context.runner.run(conversations);
  return creation;
}

