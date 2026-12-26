/** @file Start two read-only Server processes that share member events and access rules. */

import type { ClientRequest, IncomingMessage } from 'node:http';
import { onTestFinished } from 'vitest';
import { WebSocket } from 'ws';

import { encodeSession } from '@opencrane/auth/session';
import { loadAuthConfig } from '@opencrane/auth/config';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga, until } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { parseEventByType } from '@opencrane/events/parse';
import { createLogger } from '@opencrane/observability';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { realtimeMessageSchema } from '@opencrane/protocol-people-updates';
import type { RealtimeMessage } from '@opencrane/protocol-people-updates/types';

import {
  AccessRole, ActorId, MessageField, SessionFrame, SharedEvent, WorkStatus,
} from './conversations/examples.ts';
import { MemberExample } from './conversations/realtime/replicas/support/examples.ts';
import { startServer, TEST_OIDC_ENV } from './support/process/process.ts';
import { ProcessOutput, type RunningServer } from './support/process/process.types.ts';
import {
  checkReplicas,
} from './conversations/realtime/replicas/realtime-replicas-check.ts';
import type { Delivery } from './conversations/realtime/replicas/support/replicas.types.ts';

const defaultSilo = 'test';
const defaultOrganisation = 'org-acme';
const defaultOrigin = 'https://app.example.test';
const upgradedStatus = 101;
const socketWaitMs = 5000;
const cleanupTimeoutMs = 30_000;
const sessionLifetimeSeconds = 120;
const frameLimitBytes = 16 * 1024;
const rejectionLimitBytes = 1024;
const replyLimit = 64;

/** Give each browser a distinct origin, organisation and silo in isolation tests. */
interface ReplicaOptions {
  silo?: string;
  organisation?: string;
  origin?: string;
}

/** Release each resource once in reverse order and report every cleanup error. */
export async function closeReplicas(cleanup: (() => Promise<void>)[])
{
  const failures: Error[] = [];
  const remaining = cleanup.splice(0);
  remaining.reverse();
  for (const stop of remaining) {
    try {
      await stop();
    } catch (cause) {
      if (cause instanceof Error)
        failures.push(cause);
      else
        failures.push(new Error('A replica cleanup operation rejected', { cause }));
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, 'Replica fixture cleanup failed');
  }
}

/** Start one reader and keep child process output out of startup and shutdown failures. */
export async function startReplica(settings: NodeJS.ProcessEnv)
{
  let server: RunningServer;
  try {
    server = await startServer(settings);
  } catch {
    throw new Error('Replica startup failed');
  }

  /** Shut down the reader and report its exit status. */
  async function stop()
  {
    try {
      await server.stop(ProcessOutput.ExitOnly);
    } catch (cause) {
      throw new Error('Replica shutdown failed', { cause });
    }
  }
  return { ...server, stop };
}

/** Start the pair without exposing the browser credentials if setup fails. */
export async function replicasFixture(options: ReplicaOptions = {})
{
  try {
    return await createReplicas(options);
  } catch {
    throw new Error('Replica fixture setup failed');
  }
}

/** Share one event store and projection between two independently addressable readers. */
async function createReplicas(options: ReplicaOptions)
{
  const silo = options.silo ?? defaultSilo;
  const organisation = options.organisation ?? defaultOrganisation;
  const origin = options.origin ?? defaultOrigin;
  const evidence: { processes: { pid: number; port: number }[];
    connections: { pid: number; messages: Delivery[]; code: number }[] } = {
    processes: [], connections: [],
  };
  const cleanup: (() => Promise<void>)[] = [];

  /** Release the sockets before the processes and their services. */
  async function close()
  {
    await closeReplicas(cleanup);
  }
  onTestFinished(close, cleanupTimeoutMs);
  const dbs = await databases();
  cleanup.push(dbs.close.bind(dbs));
  const nats = await natsFixture();
  cleanup.push(nats.close);
  const fga = await openfga();
  cleanup.push(fga.close.bind(fga));
  const database = pgDb(dbs.queue);
  const runner = new ProjectionRunner(database, nats.reader, createLogger('replicas-test'));
  await runner.initialise(members);
  await runner.initialise(groups);
  const authz = memberAuthorisation(await createStore(fga.apiUrl, silo));
  const env = { ...TEST_OIDC_ENV, OIDC_EXPECTED_ORG_ID: organisation, SILO_ID: silo,
    OIDC_REDIRECT_URI: `${origin}/auth/callback` };
  const config = loadAuthConfig(env);
  let sequence = 0;

  /** Save a member change and optionally leave the access checks and projection behind. */
  async function append(id: string, type: string = SharedEvent.MemberJoined,
    data: EventPayload = {}, apply = true)
  {
    const raw = event(`replicas-${++sequence}`, `member-${id}`, type);
    const principal = { kind: MessageField.Human, id: `oidc-${id}` };
    const details: { email?: string; displayName?: string } = {};
    if (type === SharedEvent.MemberInvited || type === SharedEvent.MemberJoined) {
      details.email = `${id}@${silo}.example.test`;
    }
    if (type === SharedEvent.MemberJoined)
      details.displayName = `${silo} ${id}`;
    const fields = { ...raw.data, ...details, ...data };
    const parsed = parseEventByType({ ...raw, silo, principal, data: fields });
    if (!parsed.success)
      throw new Error('Invalid replica fixture event');
    let expectedSequence = 0;
    for await (const stored of nats.store.readStream(raw.subject)) {
      expectedSequence = stored.sequence;
    }
    const result = await nats.store.append({ expectedSequence, event: parsed.event });
    if (result.status !== WorkStatus.Appended)
      throw new Error('Fixture append failed');
    if (apply) {
      if (type !== SharedEvent.MemberInvited)
        await authz.handler.handle(parsed.event, database);
      await runner.run(members);
      await runner.run(groups);
    }
    const delivery: Delivery = {
      type: MemberExample.Record, memberId: id, position: result.sequence, generation: 0,
    };
    return delivery;
  }
  const invitation = { invitationId: 'invite-alice',
    invitedIdentity: { issuer: config.issuerUrl, sub: 'oidc-alice' } };
  const invited = await append(ActorId.Alice, SharedEvent.MemberInvited, invitation);
  const joined = await append(ActorId.Alice, SharedEvent.MemberJoined,
    { invitationId: 'invite-alice', role: AccessRole.Admin });
  const binding = authz.binding;
  // Run only readers; this fixture saves its own events and never runs chat work.
  const settings = {
    ...env,
    ...nats.env(),
    PILOT_RESTORE_READ_ONLY: 'true',
    DATABASE_URL: dbs.queue.options.connectionString,
    OPENFGA_API_URL: binding.apiUrl,
    OPENFGA_STORE_ID: binding.storeId,
    OPENFGA_MODEL_ID: binding.authorizationModelId,
  };

  /** Record the child process and port for the connection evidence. */
  async function start()
  {
    const server = await startReplica(settings);
    cleanup.push(server.stop);
    const pid = server.child.pid;
    if (pid === undefined)
      throw new Error('Missing replica process');
    evidence.processes.push({ pid, port: server.port });
    return { ...server, pid };
  }
  const first = await start();
  const second = await start();
  checkReplicas(first, second);

  /** Sign a browser session for the selected organisation. */
  function headers(orgId = organisation): Record<string, string>
  {
    const now = Math.floor(Date.now() / 1000);
    const session = { sub: 'oidc-alice', orgId, roles: [AccessRole.Owner],
      authTime: now, exp: now + sessionLifetimeSeconds };
    return { origin, cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  }

  /** Connect a browser and retain both accepted messages and rejected upgrades. */
  async function connect(server: RunningServer, requestHeaders = headers())
  {
    const socketOptions = { headers: requestHeaders, maxPayload: frameLimitBytes };
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, socketOptions);
    const messages: Delivery[] = [];
    const replies: RealtimeMessage[] = [];
    const upgrade = { status: upgradedStatus, body: '' };
    const observed = { pid: server.child.pid ?? 0, messages, code: 0 };
    evidence.connections.push(observed);
    let invalid = false;

    /** Check each reply before recording the cursor required for reconnect. */
    function received(raw: Buffer)
    {
      try {
        if (replies.length >= replyLimit)
          throw new Error('Too many fixture replies');
        const message = realtimeMessageSchema.parse(JSON.parse(raw.toString()));
        replies.push(message);
        const record: Delivery = { type: message.type, position: message.position,
          generation: message.generation };
        if (message.type === MemberExample.Record)
          record.memberId = message.member.memberId;
        messages.push(record);
      } catch {
        invalid = true;
        socket.terminate();
      }
    }

    /** Keep the final close code for the disconnect checks. */
    function closed(value: number)
    {
      observed.code = value;
    }

    /** Distinguish socket failures from a rejected HTTP upgrade. */
    function failed()
    {
      if (upgrade.status === upgradedStatus)
        invalid = true;
    }
    socket.on('unexpected-response', rejected);

    /** Collect a bounded reply for a rejected upgrade. */
    function rejected(_request: ClientRequest, response: IncomingMessage)
    {
      upgrade.status = response.statusCode ?? 0;

      /** Stop reading if the server returns more than a short refusal. */
      function receivedBody(chunk: Buffer)
      {
        upgrade.body += chunk.toString();
        if (upgrade.body.length > rejectionLimitBytes) {
          invalid = true;
          response.destroy();
          socket.terminate();
        }
      }

      /** Close the rejected socket when the full response is available. */
      function ended()
      {
        socket.terminate();
      }
      response.on('data', receivedBody);
      response.on('end', ended);
    }
    socket.on('message', received);
    socket.on('close', closed);
    socket.on('error', failed);

    /** Wait for a close code and fail on malformed messages. */
    async function waitClosed()
    {

      /** Check whether the peer completed the close. */
      function isClosed()
      {
        return socket.readyState === WebSocket.CLOSED;
      }
      await until(isClosed, socketWaitMs);
      if (invalid)
        throw new Error('Invalid replica socket reply');
      return observed.code;
    }

    /** Terminate the browser socket and wait for closure. */
    async function stop()
    {
      socket.terminate();
      await waitClosed();
    }
    cleanup.push(stop);

    /** Wait for the socket to open or for the server to refuse it. */
    function connected()
    {
      return socket.readyState !== WebSocket.CONNECTING;
    }
    await until(connected, socketWaitMs);
    if (socket.readyState !== WebSocket.OPEN && upgrade.status === upgradedStatus) {
      throw new Error('Replica connection failed');
    }

    /** Resume member updates from the last accepted cursor. */
    function subscribe(position = 0, generation = 0)
    {
      const request = {
        type: SessionFrame.Subscribe, topic: MemberExample.Topic, since: position, generation,
      };
      socket.send(JSON.stringify(request));
    }

    /** Wait for the requested reply or fail if the peer disconnected first. */
    async function waitFor(type: Delivery['type'], position?: number)
    {

      /** Match the message type and, when supplied, the cursor. */
      function matches(message: Delivery)
      {
        return message.type === type && (position === undefined || message.position === position);
      }

      /** Report early closure instead of waiting for a message that cannot arrive. */
      function delivered()
      {
        if (socket.readyState === WebSocket.CLOSED) {
          throw new Error(`Replica closed before ${type}: ${observed.code}`);
        }
        return messages.some(matches);
      }
      await until(delivered, socketWaitMs);
    }
    return { socket, messages, replies, upgrade, subscribe, waitFor, waitClosed };
  }
  return { first, second, connect, headers, append, dbs, nats, fga, runner, authz,
    evidence, initial: [invited, joined] };
}
