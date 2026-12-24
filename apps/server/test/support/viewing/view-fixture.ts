/** @file Build a Computer viewing session from checked member and assistant events. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { AssistantKind } from '@opencrane/events-agents/kinds';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { createStore, memberAuthorisation } from '@opencrane/authz';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { createEventStore } from '@opencrane/event-store';
import { envelope } from '@opencrane/event-store';
import { pgDb, connectMemberFeed, members, conversations, computers, ProjectionRunner }
  from '@opencrane/projections';
import { createLogger } from '@opencrane/observability';
import type { LogDestination } from '@opencrane/observability/logger.types';
import type { LiveViewOptions } from '@opencrane/computers';
import { buildServer } from '../../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

type ViewKind = (typeof AssistantKind)[keyof typeof AssistantKind];

type AppendViewEvent = (subject: string, type: string, data: EventPayload,
  project?: boolean) => Promise<ReturnType<typeof envelope>>;

export async function viewFixture(
  open: LiveViewOptions['open'],
  redirectUri?: string,
  logDestination?: LogDestination,
  assistantKind: ViewKind = 'personal',
) {
  const nats = await natsFixture();
  const dbs = await databases();
  const fga = await openfga();
  // Keep a blocked viewer read from also blocking the member-removal HTTP request.
  const memberStore = await createEventStore(nats.connection);
  const config = { ...testAuthConfig(), expectedOrgId: 'org-test',
    ...(redirectUri ? { redirectUri } : {}) };
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding);
  const db = pgDb(dbs.queue);
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const loggerOptions = { level: 'silent' };
  const logger = createLogger('view-test', loggerOptions);
  const runner = new ProjectionRunner(db, nats.store, logger);
  async function append(subject: string, type: string, data: EventPayload, project = false) {
    const event = envelope('test', subject, type, data);
    let actorId = 'alice';
    if (type === 'member.joined') {
      actorId = subject.slice('member-'.length);
    }
    event.principal = { kind: 'human', id: actorId };
    // Seed saved history, including old participant subjects that commands now refuse.
    const savedHistory = [event];
    await nats.seed(savedHistory);
    if (project) {
      await auth.handler.handle(event, db);
    }
    return event;
  }
  const directory = await mkdtemp(`${tmpdir()}/view-keys-`);
  const serverOptions = {
    ...(logDestination ? { logDestination } : {}),
    chat: { silo: 'test', store: nats.store, binding, feed, db },
    liveView: { silo: 'test', store: nats.store, binding, feed, db, open },
    memberReads: { silo: 'test', store: memberStore, binding, feed, db },
  };
  const app = buildServer(config, serverOptions);
  await seedViewMembers(append, config.issuerUrl);
  await runner.initialise(members);
  await runner.run(members);
  await seedViewComputer(append, assistantKind);
  await runner.initialise(conversations);
  await runner.run(conversations);
  await runner.initialise(computers);
  await runner.run(computers);
  async function close() {
    await app.close();
    await feed.close();
    await nats.close();
    await dbs.close();
    await fga.close();
    const removeOptions = { recursive: true, force: true };
    await rm(directory, removeOptions);
  }
  return { app, config, append, nats, binding, fga, runner, db, feed, close };
}

async function seedViewMembers(append: AppendViewEvent, issuer: string) {
  const aliceInvited = { memberId: 'alice', invitationId: 'invite', email: 'a@example.test',
    role: 'member', invitedBy: 'owner', invitedIdentity: { issuer, sub: 'alice' } };
  await append('member-alice', 'member.invited', aliceInvited);
  const aliceJoined = { memberId: 'alice', invitationId: 'invite', email: 'a@example.test',
    role: 'member', displayName: 'Alice' };
  await append('member-alice', 'member.joined', aliceJoined, true);
  const bobInvited = { memberId: 'bob', invitationId: 'invite-bob', email: 'b@example.test',
    role: 'member', invitedBy: 'owner', invitedIdentity: { issuer, sub: 'bob' } };
  await append('member-bob', 'member.invited', bobInvited);
  const bobJoined = { memberId: 'bob', invitationId: 'invite-bob', email: 'b@example.test',
    role: 'member', displayName: 'Bob' };
  await append('member-bob', 'member.joined', bobJoined, true);
}

async function seedViewComputer(append: AppendViewEvent, kind: ViewKind) {
  const assistant = { assistantId: 'assistant', ownerId: 'alice', kind };
  await append('assistant-assistant', 'assistant.created', assistant, true);
  const conversation = { conversationId: 'chat', assistantId: 'assistant',
    createdBy: 'alice', mode: 'agent_session' };
  await append('conversation-chat', 'conversation.created', conversation, true);
  const claimed = { assistantId: 'assistant', computerId: 'desktop', sandboxUid: 'sandbox',
    generation: 1, tokenId: 'token:test' };
  await append('computer-assistant', 'computer.claimed', claimed);
  const ready = { assistantId: 'assistant', computerId: 'desktop', generation: 1, podUid: 'fixture' };
  await append('computer-assistant', 'computer.ready', ready);
}
