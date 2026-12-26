/** @file Run the shared assistant against disposable services and an event history shared by the cases. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';

import { z } from 'zod';
import { expect, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { computers } from '@opencrane/projections/computers';
import { conversations } from '@opencrane/projections/conversations';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';

import { buildServer } from '../../../../src/server.ts';
import {
  AccessCase, AccessRole, ActorId, GrantResource, HttpMethod, MessageField, SharedEvent,
} from '../../examples.ts';

/** Use one test identity issuer for every HTTP and WebSocket request. */
export const config = testAuthConfig({ expectedOrgId: 'org-test' });

/** Keep the test event stream available until all the assistant cases finish. */
export let nats: Awaited<ReturnType<typeof natsFixture>>;

/** Keep access checks in an isolated OpenFGA instance. */
export let fga: Awaited<ReturnType<typeof openfga>>;

/** Share PostgreSQL projections with the HTTP and Computer fixtures. */
export let dbs: Awaited<ReturnType<typeof databases>>;

/** Send requests through the same Server instance as the shared assistant. */
export let app: ReturnType<typeof buildServer>;

/** Apply the new membership to test when OpenFGA catches up. */
export let auth: ReturnType<typeof memberAuthorisation>;

/** Let a case advance only the projections it needs. */
export let runner: ProjectionRunner;

/** Keep test keys out of the working directory. */
export let directory: string;

/** Supply the active store and access checks when opening a conversation. */
export let chat: NonNullable<Parameters<typeof buildServer>[1]>['chat'];
let counter = 0;
let delayIdentity: (() => Promise<void>) | undefined;

/** Give the shared assistant one model grant in the creation request. */
export const grants = [{ resourceType: GrantResource.Model, resourceId: 'gpt-6.1-sol' }];

/** Keep a repeatable request so tests can retry or change one field. */
export const creation = {
  commandId: 'create-shared',
  assistantId: 'team-shared',
  groupId: AccessCase.Sales,
  payingGroupId: AccessCase.Sales,
  name: 'Sales assistant',
  grants,
};

/** Save a test event and optionally update permissions before the next request. */
export async function append(subject: string, type: string, data: EventPayload, apply = true)
{
  const record = envelope('test', subject, type, data, `shared-fixture-${++counter}`);
  record.source = 'opencrane-server';
  if (type === SharedEvent.OwnerClaimed) {
    const ownerFields = z.object({ identity: z.object({ sub: z.string() }) });
    const owner = ownerFields.parse(data);
    record.principal = { kind: MessageField.Human, id: owner.identity.sub };
  }
  if (type === SharedEvent.MemberJoined) {
    const membership = z.object({ memberId: z.string() });
    const joined = membership.parse(data);
    record.principal = { kind: MessageField.Human, id: joined.memberId };
  }
  // Seed saved history, including old participant subjects that commands now refuse.
  const savedHistory = [record];
  await nats.seed(savedHistory);
  if (apply && auth.handler.eventTypes.includes(type))
    await auth.handler.handle(record, pgDb(dbs.queue));
  return record;
}

async function memberId(_silo: string, _issuer: string, sub: string)
{
  await delayIdentity?.();
  return sub;
}

/** Send a request with the named user’s session and organisation. */
export function request(
  method: typeof HttpMethod[keyof typeof HttpMethod],
  url: string,
  payload?: z.core.util.JSONType,
  sub: string = ActorId.Owner,
)
{
  const headers = {
    origin: 'https://app.example.test', 'content-type': 'application/json',
    cookie: sessionCookie(config, { sub, orgId: 'org-test',
      roles: [], authTime: 1790856000, exp: 2000000000 }).cookie,
  };
  return app.inject({ method, url, headers, ...(payload ? { payload: JSON.stringify(payload) } : {}) });
}

/** Create the initial organisation and team before any shared assistant requests. */
export async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  directory = await mkdtemp(`${tmpdir()}/shared-assistant-`);
  const binding = await createStore(fga.apiUrl, 'test');
  auth = memberAuthorisation(binding);
  const db = pgDb(dbs.queue);
  runner = new ProjectionRunner(db, nats.store, createLogger('shared-test', { level: 'silent' }));
  await runner.initialise(members);
  await runner.initialise(computers);
  await runner.initialise(conversations);
  await runner.initialise(groups);
  await append('member-bootstrap-owner', SharedEvent.OwnerClaimed, {
    memberId: 'bootstrap-owner', role: AccessRole.Owner, email: 'first@example.test',
    displayName: 'First owner', identity: { issuer: config.issuerUrl, sub: 'bootstrap-owner' },
  });
  const invited = [
    [ActorId.Owner, AccessRole.Owner],
    [ActorId.Alice, AccessRole.Member],
    [ActorId.Bob, AccessRole.Member],
  ] as const;
  for (const [id, role] of invited) {
    await append(`member-${id}`, 'member.invited', { memberId: id, role,
      email: `${id}@example.test`, invitedBy: ActorId.Owner, invitationId: `invite-${id}`,
      invitedIdentity: { issuer: config.issuerUrl, sub: id } });
    await append(`member-${id}`, SharedEvent.MemberJoined, { memberId: id, role,
      email: `${id}@example.test`, displayName: id, invitationId: `invite-${id}` });
  }
  await append('team-sales', 'team.created', {
    teamId: AccessCase.Sales, name: 'Sales', createdBy: ActorId.Owner,
  });
  for (const id of [ActorId.Alice, ActorId.Bob]) {
    await append('team-sales', 'team.member_added', {
      teamId: AccessCase.Sales, memberId: id, addedBy: ActorId.Owner,
    });
  }
  await runner.run(members);
  chat = { silo: 'test', store: nats.store, db, binding,
    feed: { memberId } };
  app = buildServer(config, { chat });
}

/** Close the test services and remove the temporary test directory. */
export async function close()
{
  await app?.close();
  await nats?.close();
  await dbs?.close();
  await fga?.close();
  if (directory)
    await rm(directory, { recursive: true, force: true });
}

/** Pause the identity lookup to check that permission checks cannot restart the deadline. */
export async function keepsOneRequestDeadline()
{
  async function stallIdentityRead()
  {
    await delay(2100);
  }
  const cases = [
    { url: '/api/assistants', sub: ActorId.Owner, subject: 'assistant-team-late-assistant',
      input: { ...creation, commandId: 'team-late-assistant', assistantId: 'team-late-assistant' } },
  ];
  delayIdentity = stallIdentityRead;
  const heads = vi.spyOn(nats.store, 'head');
  const reads = vi.spyOn(nats.store, 'readStream');
  try {
    for (const testCase of cases) {
      heads.mockClear();
      reads.mockClear();
      const started = performance.now();
      const response = await request(HttpMethod.Write, testCase.url, testCase.input, testCase.sub);
      const deadline = heads.mock.calls[0]?.[1];
      const deadlineCheck = expect(deadline);
      deadlineCheck.toBeLessThanOrEqual(started + 2500);
      for (const read of reads.mock.calls) {
        const readDeadlineCheck = expect(read[2]);
        readDeadlineCheck.toBeLessThanOrEqual(started + 2500);
      }
      assert.notEqual(response.statusCode, 200);
      const unchangedHistoryCheck = expect(await history(nats.store, testCase.subject, 'test'));
      unchangedHistoryCheck.toEqual([]);
    }
  } finally {
    delayIdentity = undefined;
    heads.mockRestore();
    reads.mockRestore();
  }
}
