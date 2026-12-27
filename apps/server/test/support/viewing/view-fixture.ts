/** @file Build a Computer viewing session from checked member and assistant events. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import type { LiveViewOptions } from '@opencrane/computers-viewing/options';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { computerClaimed, computerReady } from '@opencrane/events-computers/lifecycle';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole } from '@opencrane/events-people-membership';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { createLogger } from '@opencrane/observability';
import type { LogDestination } from '@opencrane/observability/service-logger.types';
import { pgDb, connectMemberFeed } from '@opencrane/projections-database/postgres';
import { members } from '@opencrane/projections-people-members';
import { conversations } from '@opencrane/projections-conversations-feed';
import { computers } from '@opencrane/projections-computers';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { buildServer } from '../../../src/server.ts';

type ViewKind = (typeof AssistantKind)[keyof typeof AssistantKind];

type AppendViewEvent = (subject: string, type: string, data: EventPayload,
  project?: boolean) => Promise<ReturnType<typeof envelope>>;

const silo = 'test';
const actorIdForSetup = 'alice';
const memberPrefix = 'member-';

/** Start a real Server for the selected desktop connection. The caller must close it. */
export async function viewFixture(
  open: LiveViewOptions['open'],
  redirectUri?: string,
  logDestination?: LogDestination,
  assistantKind: ViewKind = AssistantKind.Personal,
)
{
  const nats = await natsFixture();
  const dbs = await databases();
  const fga = await openfga();
  // Keep a blocked viewer read from also blocking the member-removal HTTP request.
  const memberStore = await createEventStore(nats.connection);
  const config = {
    ...testAuthConfig(),
    expectedOrgId: 'org-test',
    ...(redirectUri ? { redirectUri } : {}),
  };
  const binding = await createStore(fga.apiUrl, silo);
  const auth = memberAuthorisation(binding);
  const db = pgDb(dbs.queue);
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const loggerOptions = { level: 'silent' };
  const logger = createLogger('view-test', loggerOptions);
  const runner = new ProjectionRunner(db, nats.store, logger);

  /** Save an event and optionally apply it to access checks before the next request. */
  async function append(subject: string, type: string, data: EventPayload, project = false)
  {
    const event = envelope(silo, subject, type, data);
    let actorId = actorIdForSetup;
    if (type === MemberEvent.Joined) {
      actorId = subject.slice(memberPrefix.length);
    }
    event.principal = { kind: PrincipalKind.Human, id: actorId };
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
    chat: { silo, store: nats.store, binding, feed, db },
    liveView: { silo, store: nats.store, binding, feed, db, open },
    memberReads: { silo, store: memberStore, binding, feed, db },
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

  /** Shut down Server before releasing its event store and access services. */
  async function close()
  {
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

/** Give two people independent memberships so the test can change access for one of them. */
async function seedViewMembers(append: AppendViewEvent, issuer: string)
{
  const aliceInvited = { memberId: 'alice', invitationId: 'invite', email: 'a@example.test',
    role: MemberRole.Member, invitedBy: 'owner', invitedIdentity: { issuer, sub: 'alice' } };
  await append('member-alice', MemberEvent.Invited, aliceInvited);
  const aliceJoined = { memberId: 'alice', invitationId: 'invite', email: 'a@example.test',
    role: MemberRole.Member, displayName: 'Alice' };
  await append('member-alice', MemberEvent.Joined, aliceJoined, true);
  const bobInvited = { memberId: 'bob', invitationId: 'invite-bob', email: 'b@example.test',
    role: MemberRole.Member, invitedBy: 'owner', invitedIdentity: { issuer, sub: 'bob' } };
  await append('member-bob', MemberEvent.Invited, bobInvited);
  const bobJoined = { memberId: 'bob', invitationId: 'invite-bob', email: 'b@example.test',
    role: MemberRole.Member, displayName: 'Bob' };
  await append('member-bob', MemberEvent.Joined, bobJoined, true);
}

/** Bind the assistant chat to the first generation of its Computer. */
async function seedViewComputer(append: AppendViewEvent, kind: ViewKind)
{
  const assistant = { assistantId: 'assistant', ownerId: 'alice', kind };
  await append('assistant-assistant', AssistantEventType.Created, assistant, true);
  const conversation = { conversationId: 'chat', assistantId: 'assistant',
    createdBy: 'alice', mode: ConversationMode.Assistant };
  await append('conversation-chat', ConversationEventType.Created, conversation, true);
  const claimed = { assistantId: 'assistant', computerId: 'desktop', sandboxUid: 'sandbox',
    generation: 1, tokenId: 'token:test' };
  await append('computer-assistant', computerClaimed, claimed);
  const ready = { assistantId: 'assistant', computerId: 'desktop', generation: 1, podUid: 'fixture' };
  await append('computer-assistant', computerReady, ready);
}
