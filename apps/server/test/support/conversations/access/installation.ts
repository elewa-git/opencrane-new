/** @file Start an isolated Server with real membership checks, chat tables and an event store. */

import { once } from 'node:events';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Client } from 'minio/dist/esm/minio.mjs';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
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
import { chatCommand } from '@opencrane/conversations/commands';

import type { ChatOptions } from '../../../../src/chat/options.ts';
import { buildServer } from '../../../../src/server.ts';
import {
  ActorId, AccessRole, AssistantKind, SessionContext, SharedEvent, MessageField,
} from '../../../conversations/examples.ts';
import { proxyRoot } from './examples.ts';

/** Forward permission requests to OpenFGA and count only the actual checks. */
async function countedOpenFga(apiUrl: string)
{
  let checks = 0;
  const proxy = createServer(forward);

  /** Keep the original request method and headers when asking OpenFGA. */
  function forward(incoming: IncomingMessage, outgoing: ServerResponse)
  {
    if (incoming.url?.endsWith('/check'))
      checks++;
    const target = new URL(incoming.url ?? proxyRoot, apiUrl);
    const options = { method: incoming.method, headers: incoming.headers };
    const forwarded = request(target, options, respond);

    /** Return the actual permission result to Server. */
    function respond(response: IncomingMessage)
    {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    }

    /** Make a failed request visible to the test client. */
    function fail()
    {
      outgoing.writeHead(502);
      outgoing.end();
    }
    forwarded.on('error', fail);
    incoming.pipe(forwarded);
  }
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const address = proxy.address();
  if (!address || typeof address === 'string')
    throw new Error('No proxy port');

  /** Report how many times Server asked for a permission decision. */
  function checkCount()
  {
    return checks;
  }

  /** Release the listeners and services opened for this test. */
  async function close()
  {

    /** Stop producing activity and wait for the last update to finish. */
    function stop(resolve: () => void)
    {
      proxy.close(resolve);
      proxy.closeAllConnections();
    }
    await new Promise<void>(stop);
  }
  return { apiUrl: `http://127.0.0.1:${address.port}`, checkCount, close };
}

/** Start the same chat, authorisation and database services for each reader. */
export async function fixture(countChecks = false)
{
  const nats = await natsFixture();
  const dbs = await databases();
  const fga = await openfga();
  let fgaProxy: Awaited<ReturnType<typeof countedOpenFga>> | undefined;
  if (countChecks)
    fgaProxy = await countedOpenFga(fga.apiUrl);
  const directory = await mkdtemp(`${tmpdir()}/review-p4-4-`);
  const config = { ...testAuthConfig(), expectedOrgId: 'org-test' };
  const binding = await createStore(fgaProxy?.apiUrl ?? fga.apiUrl, 'test');
  const db = pgDb(dbs.queue);
  const auth = memberAuthorisation(binding);

  const runner = new ProjectionRunner(db, nats.store, createLogger('review'));
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const options: ChatOptions = { silo: 'test', store: nats.store, db, binding, feed };
  const objects = new Client({ endPoint: '127.0.0.1' });

  /** Fail immediately if a file read starts an upload scan. */
  function unusedScan(): Promise<never>
  {
    throw new Error('Reads must not scan a file');
  }
  const app = buildServer(config, { chat: options, memberReads: options, files: { ...options, objects,
    scan: unusedScan } });

  /** Save a fact and choose whether access checks can see its effect yet. */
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
      role: AccessRole.Member, invitedBy: ActorId.Owner, invitedIdentity: { issuer: config.issuerUrl,
        sub: memberId },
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

  /** Sign the requested member into this installation for the next read. */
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

  /** Start a personal assistant conversation with a visible opening message. */
  async function agentSession(conversationId: string)
  {

    await append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, {
      conversationId, createdBy: ActorId.Alice, mode: SessionContext.Agent, assistantId: 'assistant',
    });
    const author = { silo: 'test', memberId: ActorId.Alice };
    await chatCommand(nats.store, author, { id: `${conversationId}-turn`, conversationId, text: 'Hello' });
    await runner.run(conversations);
  }

  /** Release the listeners and services opened for this test. */
  async function close()
  {
    await app.close();
    await feed.close();
    await nats.close();
    await dbs.close();
    await fgaProxy?.close();
    await fga.close();
    await rm(directory, { recursive: true, force: true });
  }
  return { app, nats, db, runner, headers, append, agentSession, close,
    config, options, objects, feed, fgaProxy, auth };
}
