/** @file Set up two members and a conversation for colleague chat tests. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { expect } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { members } from '@opencrane/projections-people-members';
import { groups } from '@opencrane/projections-people-groups';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { pgDb, connectMemberFeed } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import type { ChatOptions } from '../../../../src/chat/options.ts';
import { buildServer } from '../../../../src/server.ts';
import { AccessRole, ActorId, AssistantKind, MessageField, SharedEvent }
  from '../../../conversations/examples.ts';
import { ChatAccess, StartWire } from '../../../conversations/children/wire-examples.ts';

/** Keep the owner separate from the two colleagues named in a direct chat. */
const ownerId = 'carol';

/** Prepare the two participants and an owner who is outside their conversation. */
export async function directFixture()
{
  const nats = await natsFixture();
  const dbs = await databases();
  const fga = await openfga();
  const directory = await mkdtemp(`${tmpdir()}/direct-http-`);
  const config = { ...testAuthConfig(), expectedOrgId: 'org-test' };
  const binding = await createStore(fga.apiUrl, 'test');
  const db = pgDb(dbs.queue);
  const auth = memberAuthorisation(binding);

  const runner = new ProjectionRunner(db, nats.store, createLogger('direct-test'));
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const options: ChatOptions = { silo: 'test', store: nats.store, db, binding, feed };
  const app = buildServer(config, { chat: options });

  /** Seed saved membership and optionally apply its access change immediately. */
  async function append(subject: string, type: string, data: EventPayload, iam = true)
  {
    const event = envelope('test', subject, type, data);
    event.principal = { id: subject.slice('member-'.length), kind: MessageField.Human };
    // Seed saved history, including old participant subjects that commands now refuse.
    const savedHistory = [event];
    await nats.seed(savedHistory);
    if (iam)
      await auth.handler.handle(event, db);
    return event;
  }
  for (const memberId of [ActorId.Alice, ActorId.Bob, ownerId]) {
    await append(`member-${memberId}`, SharedEvent.MemberInvited, {
      memberId, invitationId: `invite-${memberId}`, email: `${memberId}@example.test`,
      role: AccessRole.Member, invitedBy: ActorId.Owner,
      invitedIdentity: { issuer: config.issuerUrl, sub: memberId },
    }, false);
    await append(`member-${memberId}`, SharedEvent.MemberJoined, {
      memberId, invitationId: `invite-${memberId}`, email: `${memberId}@example.test`,
      displayName: memberId, role: memberId === ownerId ? AccessRole.Owner : AccessRole.Member,
    });
  }
  await append('assistant-assistant', SharedEvent.AssistantCreated, {
    assistantId: 'assistant', ownerId: ActorId.Alice, kind: AssistantKind.Personal,
  });
  for (const projection of [members, groups, conversations, computers]) {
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

  /** Create a conversation and wait for membership and display reads to catch up. */
  async function create(mode: string = StartWire.Direct)
  {
    const directInput = {
      id: 'create', conversationId: 'direct', mode: StartWire.Direct, colleagueId: ActorId.Bob,
    };
    const groupInput = { id: 'create', conversationId: 'direct', mode: ChatAccess.Group,
      participantIds: [ActorId.Alice, ActorId.Bob] };
    let input: typeof directInput | typeof groupInput = directInput;
    if (mode === ChatAccess.Group)
      input = groupInput;
    const response = await app.inject({
      method: 'POST', url: '/api/conversations', headers: headers(), payload: input,
    });
    expect(response.statusCode).toBe(200);
    const rows = await history(nats.store, 'conversation-direct', 'test');
    await auth.handler.handle(rows[0]!.event, db);
    await runner.run(conversations);
    return input;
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
  return { app, nats, db, auth, runner, headers, append, create, close, config, options, fga, directory, feed };
}

