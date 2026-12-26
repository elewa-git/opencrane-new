import { mkdtemp, rm } from 'node:fs/promises';

import { expect } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { type MemoryIdentity, type memoryWrittenDataSchema } from '@opencrane/events/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { createLogger } from '@opencrane/observability';
import { computers } from '@opencrane/projections/computers';
import { conversations } from '@opencrane/projections/conversations';
import { groups } from '@opencrane/projections/groups';
import { memoryKeys, memoryScopeId } from '@opencrane/projections/memory-keys';
import { memoryProjection } from '@opencrane/projections/memory';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { buildServer } from '../../../../src/server.ts';
import { directChatExample } from '../../../memory/examples.ts';

export const config = testAuthConfig({ expectedOrgId: 'org-acme' });

export let nats: Awaited<ReturnType<typeof natsFixture>>;

let fga: Awaited<ReturnType<typeof openfga>>;

export let storage: Awaited<ReturnType<typeof databases>>;

export let auth: ReturnType<typeof memberAuthorisation>;

export let app: ReturnType<typeof buildServer>;

export let runner: ProjectionRunner;

export let keys: ReturnType<typeof memoryKeys>;

export let directory: string;

export let memory: MemoryOptions & { keyDirectory: string };

let count = 0;

export const projection = memoryProjection({ decrypt });

export function decrypt(identity: MemoryIdentity, encrypted: { ciphertext: string; keyId: string }) {
  return keys.decrypt(identity, encrypted);
}

export async function append(subject: string, type: string, data: EventPayload, apply = true,
  silo = 'acme', principal = 'bob') {
  const id = `memory-test-${++count}`;
  const principalValue = { kind: 'human' as const, id: principal };
  const record = { ...event(id, subject, type), silo, data, commandId: id,
    principal: principalValue };
  if (type === 'computer.turn_started') record.source = 'opencrane-server';
  const command = { event: record, expectedSequence: await nats.store.head(subject),
    historyChecked: true as const };
  expect((await nats.store.append(command)).status).toBe('appended');
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(storage.queue));
  }
  return record;
}

export async function write(ownerId: string, scopeKind: MemoryIdentity['scopeKind'],
  memoryId: string, text = 'Deliveries café 東京', pinned = false, silo = 'acme',
  sources: z.infer<typeof memoryWrittenDataSchema>['sources'] = [], expiresAt: string | null = null) {
  const scopeId = memoryScopeId(silo, scopeKind, ownerId);
  const identity = { silo, scopeId, scopeKind, ownerId, memoryId, revision: 1 };
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, text);
  const data = { schemaVersion: 1, scopeId, scopeKind, ownerId, memoryId, revision: 1,
    kind: 'fact', pinned, expiresAt, sources, dependsOn: [], ...encrypted };
  return append(`scope-${scopeId}`, 'memory.written', data, true, silo);
}

function resolveMember(_silo: string, _issuer: string, subject: string) {
  return Promise.resolve(subject.replace('idp-', ''));
}

export function get(url: string, memberId = 'bob', orgId = 'org-acme') {
  const session = { sub: `idp-${memberId}`, orgId, roles: ['owner'],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  return app.inject({ method: 'GET', url, headers });
}

export function path(ownerId: string, kind: MemoryIdentity['scopeKind'] = 'person') {
  return `/api/memory/${memoryScopeId('acme', kind, ownerId)}`;
}

export async function setup() {
  nats = await natsFixture();
  fga = await openfga();
  storage = await databases();
  directory = await mkdtemp('/tmp/memory-http-');
  keys = memoryKeys(directory);
  const binding = await createStore(fga.apiUrl, 'acme');
  auth = memberAuthorisation(binding);
  const db = pgDb(storage.queue);
  runner = new ProjectionRunner(db, nats.reader, createLogger('memory-http'));
  for (const target of [projection, groups, computers, conversations]) await runner.initialise(target);
  for (const [memberId, role] of [['owner', 'owner'], ['admin', 'admin'], ['bob', 'member']]) {
    await append(`member-${memberId}`, 'member.joined', {
      memberId, role, email: `${memberId}@example.test`, displayName: memberId,
    });
  }
  await append('team-sales', 'team.created',
    { teamId: 'sales', name: 'Sales', createdBy: 'owner' });
  await append('team-sales', 'team.member_added',
    { teamId: 'sales', memberId: 'bob', addedBy: 'owner' });
  for (const [assistantId, kind, ownerId] of [
    ['personal', 'personal', 'bob'], ['shared', 'team', 'sales'],
  ]) {
    await append(`assistant-${assistantId}`, 'assistant.created', { assistantId, kind, ownerId });
    const scopeId = memoryScopeId('acme', 'assistant_notes', assistantId!);
    await append(grantStream('memory_read', scopeId), 'grant.given', {
      resourceType: 'memory_read', resourceId: scopeId,
      granteeKind: 'member', granteeId: 'bob', grantedBy: 'owner',
    });
    await write(assistantId!, 'assistant_notes', 'note');
  }
  await write('bob', 'person', 'own');
  await write('owner', 'person', 'private');
  await write('sales', 'group', 'shared');
  await write('bob', 'person', 'foreign', 'Foreign secret', false, 'foreign');
  for (const target of [projection, groups, computers]) await runner.run(target);
  memory = { silo: 'acme', store: nats.store, db, binding,
    feed: { memberId: resolveMember }, keyDirectory: directory };
  memory.chat = { ...memory };
  app = buildServer(config, { memory });
}

export async function cleanup() {
  await app?.close();
  await storage?.close();
  await fga?.close();
  await nats?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
}

export async function notes(assistantId: string, granteeKind = 'member', granteeId = 'bob') {
  const created = await append(`assistant-${assistantId}`, 'assistant.created',
    { assistantId, kind: 'team', ownerId: 'sales' });
  const scopeId = memoryScopeId('acme', 'assistant_notes', assistantId);
  const granted = await append(grantStream('memory_read', scopeId), 'grant.given', {
    resourceType: 'memory_read', resourceId: scopeId, granteeKind, granteeId,
    grantedBy: 'owner',
  });
  await write(assistantId, 'assistant_notes', 'note');
  for (const target of [projection, groups, computers]) await runner.run(target);
  return { created, granted, scopeId };
}

export function createSourceConversation(conversationId: string)
{
  return append(`conversation-${conversationId}`, 'conversation.created', {
    conversationId, createdBy: 'bob', mode: directChatExample, participantIds: ['bob', 'owner'],
  });
}

export function remember(owner: string, kind: MemoryIdentity['scopeKind'], commandId: string,
  member = 'bob', extra: Record<string, unknown> = {}, sessionExpiry = 2000000000) {
  const session = { sub: `idp-${member}`, orgId: 'org-acme', roles: ['owner'],
    authTime: 1790856000, exp: sessionExpiry };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
  const payload = { commandId, text: 'A human statement', kind: 'fact', pinned: false,
    expiresAt: null, sources: [], dependsOn: [], ...extra };
  return app.inject({ method: 'POST', url: `${path(owner, kind)}/facts`, headers, payload });
}

export async function writeGrant(assistantId: string) {
  const scopeId = memoryScopeId('acme', 'assistant_notes', assistantId);
  await append(grantStream('memory_write', scopeId), 'grant.given', {
    resourceType: 'memory_write', resourceId: scopeId, granteeKind: 'member',
    granteeId: 'bob', grantedBy: 'owner',
  });
}

export function forget(memoryId: string, commandId: string, expectedRevision = 1,
  owner = 'bob', member = 'bob', extra: Record<string, unknown> = {}) {
  const session = { sub: `idp-${member}`, orgId: 'org-acme', roles: ['owner', 'admin'],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
  const payload = { commandId, expectedRevision, ...extra };
  return app.inject({ method: 'POST',
    url: `${path(owner)}/facts/${memoryId}/forget`, headers, payload });
}

export async function forgetTarget(label: string) {
  const response = await remember('bob', 'person', `store-${label}`);
  expect(response.statusCode).toBe(200);
  await runner.run(projection);
  return response.json<{ memoryId: string }>().memoryId;
}

export type SharedForgetKind = 'group' | 'personal' | 'team';

export async function sharedForgetTarget(kind: SharedForgetKind, label: string, rights = 'both') {
  const ownerId = `forget-${kind}-${label}`;
  const teamId = `${ownerId}-team`;
  const scopeKind: MemoryIdentity['scopeKind'] = kind === 'group' ? 'group' : 'assistant_notes';
  const scopeId = memoryScopeId('acme', scopeKind, ownerId);
  const groupId = kind === 'group' ? ownerId : teamId;
  if (kind !== 'personal' || rights === 'team-grants') {
    await append(`team-${groupId}`, 'team.created',
      { teamId: groupId, name: 'Forget tests', createdBy: 'owner' });
    await append(`team-${groupId}`, 'team.member_added',
      { teamId: groupId, memberId: 'bob', addedBy: 'owner' });
  }
  if (kind !== 'group') {
    const assistantOwner = kind === 'personal' ? 'bob' : teamId;
    await append(`assistant-${ownerId}`, 'assistant.created',
      { assistantId: ownerId, kind, ownerId: assistantOwner });
  }
  for (const operation of ['read', 'write']) {
    if (rights !== 'both' && rights !== 'team-grants' && rights !== operation) continue;
    const granteeKind = rights === 'team-grants' ? 'team' : 'member';
    let granteeId = 'bob';
    if (granteeKind === 'team') granteeId = groupId;
    await append(grantStream(`memory_${operation}`, scopeId), 'grant.given', {
      resourceType: `memory_${operation}`, resourceId: scopeId, granteeKind,
      granteeId, grantedBy: 'owner' });
  }
  await write(ownerId, scopeKind, 'target', 'Shared private memory');
  for (const target of [groups, computers, projection]) await runner.run(target);
  const url = path(ownerId, scopeKind);
  const audience = kind === 'personal' ? { kind: 'person', ownerId: 'bob' }
    : { kind: 'group', ownerId: groupId };
  return { ownerId, scopeKind, scopeId, groupId, url, audience };
}

export type SharedForgetTarget = Awaited<ReturnType<typeof sharedForgetTarget>>;

export function sharedForget(target: SharedForgetTarget, commandId = 'forget', member = 'bob',
  memoryId = 'target') {
  const session = { sub: `idp-${member}`, orgId: 'org-acme', roles: ['admin'],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
  const payload = { commandId, expectedRevision: 1 };
  return app.inject({ method: 'POST', url: `${target.url}/facts/${memoryId}/forget`,
    headers, payload });
}

export async function revokeShared(target: SharedForgetTarget, operation = 'write', apply = true) {
  const resourceType = `memory_${operation}`;
  return append(grantStream(resourceType, target.scopeId), 'grant.revoked', {
    resourceType, resourceId: target.scopeId, granteeKind: 'member', granteeId: 'bob',
    revokedBy: 'owner' }, apply);
}

/** Advance the event and command sequence for this suite. */
export function nextNumber()
{
  count += 1;
  return count;
}

/** Use the restarted server for subsequent HTTP checks. */
export function useApp(replacement: typeof app)
{
  app = replacement;
}
