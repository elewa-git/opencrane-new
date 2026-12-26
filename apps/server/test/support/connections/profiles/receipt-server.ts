/** @file Serve private profile receipts from a temporary organisation and its event history. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, vi } from 'vitest';

import { createEventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { envelope } from '@opencrane/event-store/model-event';
import { pgDb } from '@opencrane/projections/postgres';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { sha256HexOfJson } from '@opencrane/events-digest';

import { buildServer } from '../../../../src/server.ts';
import {
  shortDuplicateWindowFixture,
} from '../../process/events/duplicate-window.ts';
import {
  AccessRole, ActorId, MessageField, SharedEvent,
} from '../../../conversations/examples.ts';
import { AccountReview, stagedKey, keySaveWindowMs } from '../../../connections/account-examples.ts';
import { ConnectionExample, checkPrivacy } from '../../../connections/access/profile-responses.ts';
import {
  ProfileEvent, HistoryCase, installedConnection, reviewWindowMs, accessWindowMs,
  historyWindowMs, slowHistoryMs, administratorId,
} from './receipt-examples.ts';

const millisecondsPerSecond = 1_000;
const sessionSeconds = 60;
const config = testAuthConfig({ expectedOrgId: ConnectionExample.Organisation });

/** Detect leaks of the test store’s private key reference. */
export const privateCanary = 'private-custody-canary';

/** Detect leaks of the synthetic credential value. */
export const material = 'synthetic-bearer-value';

/** Observe the actual writes and reads made by the account routes. */
export let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;

/** Use the test database when coordinating a profile change. */
export let storage: Awaited<ReturnType<typeof databases>>;

/** Send requests through the current Server, including after a restart. */
export let app: ReturnType<typeof buildServer>;

/** Use the same organisation and OpenFGA store for each account operation. */
export let binding: Awaited<ReturnType<typeof createStore>>;
let counter = 0;
const logs: string[] = [];

/** Keep each structured log entry so tests can detect accidental credential disclosure. */
function write(line: string)
{
  logs.push(line);
}
const logDestination = { write };

/** Start the member routes with the chosen history reader and a local log sink. */
function startApp(store = nats.store)
{
  /** Use the test subject as the stable member id. */
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject);
  }
  const memberReads = { silo: 'test', store, binding,
    db: pgDb(storage.queue), feed: { memberId } };
  return buildServer(config, { memberReads, logDestination });
}

/** Record membership and apply it to the permission service before reading receipts. */
async function join(memberId: string)
{
  const role = memberId === administratorId ? AccessRole.Admin : AccessRole.Member;
  const data = { memberId, role, email: `${memberId}@example.test`, displayName: memberId };
  const event = envelope('test', `member-${memberId}`, SharedEvent.MemberJoined, data);
  const expectedSequence = await nats.store.head(event.subject);
  await nats.store.append({ event, expectedSequence });
  await applyAccess(event);
}

/** Start the temporary services for the two members and their administrator. */
export async function initialise()
{
  logs.length = 0;
  counter = 0;
  nats = await shortDuplicateWindowFixture();
  fga = await openfga();
  storage = await databases();
  binding = await createStore(fga.apiUrl, 'test');
  for (const member of [ActorId.Alice, ActorId.Bob, administratorId]) {
    await join(member);
  }
  vi.stubEnv('LOG_LEVEL', 'info');
  app = startApp();
}

/** Stop the Server and release the per-suite test services. */
export async function close()
{
  await app?.close();
  await storage?.close();
  await fga?.close();
  await nats?.close();
  vi.unstubAllEnvs();
}

/** Use a signed session even when the test deliberately requests another organisation. */
export function headers(memberId: string = ActorId.Alice, orgId: string = ConnectionExample.Organisation)
{
  const now = Math.floor(Date.now() / millisecondsPerSecond);
  const session = { sub: memberId, orgId, roles: [AccessRole.Owner], authTime: now,
    exp: now + sessionSeconds };
  return { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
}

/** Record a private account and publish its reviewed tool catalogue. */
export async function savedProfile(serverId = `server${counter + 1}`, changeRef = `save${counter + 1}`)
{
  counter += 1;
  const profileId = `profile${counter}`;
  const subject = `connection-alice-${serverId}-${profileId}`;
  const locator = 'https://example.test/mcp';
  const operationId = sha256HexOfJson(['test', subject, changeRef]);
  const ownerId: string = ActorId.Alice;
  const data = { userId: ownerId, serverId, profile: profileId,
    secretRef: `secret:${privateCanary}`, activation: {
      connectionId: installedConnection, ownerKind: AccountReview.Personal,
        purpose: AccountReview.Personal, generation: 1,
      uid: privateCanary, resourceVersion: privateCanary, endpointDigest: sha256HexOfJson(locator),
      operationId, changedBy: ownerId, expectedSequence: 0,
      appendUntil: Date.now() + keySaveWindowMs, reason: ConnectionExample.CreateToken,
    } };
  const event = envelope('test', subject, ProfileEvent.Created, data, data.activation.operationId);
  event.source = 'opencrane-server';
  event.commandId = changeRef;
  event.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([event]);
  const revision = await nats.store.head(subject);
  const registered = envelope('test', `mcp-${serverId}`, 'mcp.server_registered',
    { serverId, kind: AccountReview.Remote, locator, registeredBy: administratorId });
  const now = Date.now();
  const catalogue = { serverId, connectionId: installedConnection, accountMode: AccountReview.Personal,
    tools: [], toolCount: 0, schemaDigest: catalogueDigest([]),
    checkedAt: new Date(now).toISOString(), expiresAt: new Date(now + reviewWindowMs).toISOString() };
  const discovered = envelope('test', registered.subject, 'mcp.server_discovered', catalogue);
  await nats.seed([registered, discovered]);
  const policyRevision = await nats.store.head(registered.subject);
  const reviewed = envelope('test', registered.subject, 'mcp.server_reviewed', {
    serverId, connectionId: installedConnection, accountMode: AccountReview.Personal, tools: [],
    catalogueDigest: catalogue.schemaDigest, policyRevision, reviewedBy: administratorId,
  });
  reviewed.principal = { kind: MessageField.Human, id: administratorId };
  const published = envelope('test', registered.subject, 'mcp.server_published',
    { serverId, publishedBy: administratorId });
  await nats.seed([reviewed, published]);
  const url = `/api/my/tools/${serverId}/profiles/${profileId}`;
  return { serverId, profileId, subject, event, data, revision, url, changeRef };
}

/** Apply membership or grant changes to the same store the test Server checks. */
export async function applyAccess(event: StoredEvent['event'])
{
  const membership = memberAuthorisation(binding);
  await membership.handler.handle(event, pgDb(storage.queue));
}

/** Return the member routes to their original event store after a restart test. */
export async function restart()
{
  await app.close();
  app = startApp();
}

/** Prove that the same receipt is recoverable with a different event-store client. */
export async function restartWithNewConnection()
{
  await app.close();
  const connection = await nats.client('command');
  const store = await createEventStore(connection);
  app = startApp(store);
  return store;
}

/** Check that a receipt cannot expose credential details in a reply or log. */
export async function get(url: string, member: string = ActorId.Alice)
{
  const response = await app.inject({ url, headers: headers(member) });
  checkPrivacy(response, logs, privateCanary);
  checkPrivacy(response, logs, material);
  return response;
}

/** Check which stream each receipt lookup consulted. */
export function readSubject(call: Parameters<typeof nats.store.readStream>)
{
  return call[0];
}

/** Look up a change using the exact reference sent by the member. */
export function receiptUrl(fixture: Pick<Awaited<ReturnType<typeof savedProfile>>, 'url' | 'changeRef'>,
  changeRef = fixture.changeRef)
{
  return `${fixture.url}/changes/${changeRef}`;
}

/** Keep the credential in the test store while returning its private reference. */
export function stage()
{
  const identity = { reference: privateCanary, uid: privateCanary, resourceVersion: privateCanary };
  return Promise.resolve({ status: stagedKey.status, identity });
}

/** Check successful, absent, failed and delayed reads against the current membership. */
export const outcomes = [HistoryCase.Present, ConnectionExample.Missing, HistoryCase.Removed,
  HistoryCase.Failed, ConnectionExample.SlowRead] as const;

/** Read the saved change as the membership or conversation stream advances. */
export async function checkAccess(
  fixture: Pick<Awaited<ReturnType<typeof savedProfile>>, 'url' | 'changeRef' | 'subject'>,
  outcome: typeof outcomes[number],
)
{
  const read = nats.store.readStream.bind(nats.store);
  const subjects: string[] = [];
  let removed: ReturnType<typeof envelope> | undefined;

  /** Vary the response and membership while the receipt history is being loaded. */
  async function* duringLoad(subject: string, from?: number, deadline?: number)
  {
    subjects.push(subject);
    if (subject === fixture.subject) {
      assert.ok(deadline);
      assert.ok(deadline - performance.now() > accessWindowMs);
      assert.ok(deadline - performance.now() <= historyWindowMs);
      if (outcome === ConnectionExample.SlowRead) {
        await delay(slowHistoryMs);
        await nats.seed([envelope('test', 'conversation-busy', 'conversation.closed',
          { conversationId: 'busy', closedBy: ActorId.Alice })]);
      } else if (outcome !== HistoryCase.Failed) {
        removed = envelope('test', ConnectionExample.MemberStream, ConnectionExample.MemberRemoved,
          { memberId: ActorId.Alice, removedBy: administratorId });
        await nats.seed([removed]);
      }
      if (outcome === HistoryCase.Removed || outcome === HistoryCase.Failed) {
        throw new Error(privateCanary);
      }
      if (outcome === ConnectionExample.Missing) {
        return;
      }
    }
    yield* read(subject, from, deadline);
  }
  const duringLoadSpy = vi.spyOn(nats.store, 'readStream');
  duringLoadSpy.mockImplementation(duringLoad);
  try {
    const response = await get(receiptUrl(fixture));
    let expected = 403;
    if (outcome === ConnectionExample.SlowRead) {
      expected = 200;
    }
    if (outcome === HistoryCase.Failed) {
      expected = 503;
    }
    assert.equal(response.statusCode, expected);
    const subjectsCheck = expect(subjects);
    subjectsCheck.toEqual([fixture.subject, ConnectionExample.MemberStream,
      ConnectionExample.OwnershipStream]);
  } finally {
    vi.restoreAllMocks();
    if (removed)
      await applyAccess(removed);
    await join(ActorId.Alice);
  }
}
