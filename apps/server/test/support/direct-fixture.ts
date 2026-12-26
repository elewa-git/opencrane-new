/** @file Set up two members and a conversation for colleague chat tests. */
import type { ChatOptions } from '../../src/chat/options.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { expect } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession } from '@opencrane/auth';
import { createStore, memberAuthorisation } from '@opencrane/authz';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { members } from '@opencrane/projections/members';
import { groups } from '@opencrane/projections/groups';
import { computers } from '@opencrane/projections/computers';
import { conversations } from '@opencrane/projections/conversations';
import { pgDb, connectMemberFeed } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { buildServer } from '../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

export async function directFixture() {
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
  async function append(subject: string, type: string, data: EventPayload, iam = true) {
    const event = envelope('test', subject, type, data);
    event.principal = { id: subject.slice('member-'.length), kind: 'human' };
    // Seed saved history, including old participant subjects that commands now refuse.
    const savedHistory = [event];
    await nats.seed(savedHistory);
    if (iam) await auth.handler.handle(event, db);
    return event;
  }
  for (const memberId of ['alice', 'bob', 'carol']) {
    await append(`member-${memberId}`, 'member.invited', {
      memberId, invitationId: `invite-${memberId}`, email: `${memberId}@example.test`,
      role: 'member', invitedBy: 'owner', invitedIdentity: { issuer: config.issuerUrl, sub: memberId },
    }, false);
    await append(`member-${memberId}`, 'member.joined', {
      memberId, invitationId: `invite-${memberId}`, email: `${memberId}@example.test`,
      displayName: memberId, role: memberId === 'carol' ? 'owner' : 'member',
    });
  }
  await append('assistant-assistant', 'assistant.created', {
    assistantId: 'assistant', ownerId: 'alice', kind: 'personal',
  });
  for (const projection of [members, groups, conversations, computers]) {
    await runner.initialise(projection);
    await runner.run(projection);
  }
  function headers(memberId = 'alice') {
    const session = {
      sub: memberId, orgId: 'org-test', roles: [],
      authTime: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 600,
    };
    return {
      origin: new URL(config.redirectUri).origin,
      cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    };
  }
  async function create(mode = 'direct') {
    const directInput = { id: 'create', conversationId: 'direct', mode: 'direct', colleagueId: 'bob' };
    const groupInput = { id: 'create', conversationId: 'direct', mode: 'group',
      participantIds: ['alice', 'bob'] };
    let input: typeof directInput | typeof groupInput = directInput;
    if (mode === 'group') input = groupInput;
    const response = await app.inject({
      method: 'POST', url: '/api/conversations', headers: headers(), payload: input,
    });
    expect(response.statusCode).toBe(200);
    const rows = await history(nats.store, 'conversation-direct', 'test');
    await auth.handler.handle(rows[0]!.event, db);
    await runner.run(conversations);
    return input;
  }
  async function close() {
    await app.close();
    await feed.close();
    await nats.close();
    await dbs.close();
    await fga.close();
    await rm(directory, { recursive: true, force: true });
  }
  return { app, nats, db, auth, runner, headers, append, create, close, config, options, fga, directory, feed };
}

