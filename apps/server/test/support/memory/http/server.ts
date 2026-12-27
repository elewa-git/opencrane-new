/** @file Exercise Server Memory routes with isolated events, permissions and temporary keys. */

import { strictEqual } from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';

import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { MemoryIdentity } from '@opencrane/events/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { createLogger } from '@opencrane/observability';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { groups } from '@opencrane/projections-people-groups';
import { memoryKeys, memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { buildServer } from '../../../../src/server.ts';
import { directChatExample } from '../../../memory/examples.ts';
import type {
  EncryptedFact, ForgetOptions, RememberOptions, SharedForgetKind, SharedForgetTarget,
  WriteOptions,
} from './server.types.ts';
import { EventSample, FactSample, MemberSample, Scenario, ScopeSample } from './examples.ts';

/** Sign in members of the test organisation using the same cookie as Server. */
export const config = testAuthConfig({ expectedOrgId: MemberSample.Organisation });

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

/** Rebuild the fact index with the keys that belong to this test. */
export const projection = memoryProjection({ decrypt });

/** Use the suite’s key directory when the projection reads a saved revision. */
export function decrypt(identity: MemoryIdentity, encrypted: EncryptedFact)
{
  return keys.decrypt(identity, encrypted);
}

/** Record one event and apply its access changes unless the test needs a pending grant. */
export async function append(subject: string, type: string, data: EventPayload, apply = true,
  silo: string = MemberSample.Acme)
{
  const id = `memory-test-${++count}`;
  const principalValue = { kind: MemberSample.Human, id: MemberSample.Bob };
  const record = { ...event(id, subject, type), silo, data, commandId: id,
    principal: principalValue };
  if (type === EventSample.ComputerTurnStarted) {
    record.source = 'opencrane-server';
  }
  const command = { event: record, expectedSequence: await nats.store.head(subject),
    historyChecked: true as const };
  strictEqual((await nats.store.append(command)).status, 'appended');
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(storage.queue));
  }
  return record;
}

/** Encrypt and append a fact without taking the HTTP path under test. */
export async function write(ownerId: string, scopeKind: MemoryIdentity['scopeKind'],
  memoryId: string, text: string = FactSample.MultilingualText, options: WriteOptions = {})
{
  const { pinned = false, silo = MemberSample.Acme, sources = [], expiresAt = null } = options;
  const scopeId = memoryScopeId(silo, scopeKind, ownerId);
  const identity = { silo, scopeId, scopeKind, ownerId, memoryId, revision: 1 };
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, text);
  const data = { schemaVersion: 1, scopeId, scopeKind, ownerId, memoryId, revision: 1,
    kind: FactSample.Fact, pinned, expiresAt, sources, dependsOn: [], ...encrypted };
  return append(`scope-${scopeId}`, 'memory.written', data, true, silo);
}

/** Translate the test identity provider’s subject into a member ID. */
function resolveMember(_silo: string, _issuer: string, subject: string)
{
  return Promise.resolve(subject.replace('idp-', ''));
}

/** Read a route using the named member’s session and organisation. */
export function get(url: string, memberId: string = MemberSample.Bob, orgId: string = MemberSample.Organisation)
{
  const session = { sub: `idp-${memberId}`, orgId, roles: ['owner'],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  return app.inject({ method: 'GET', url, headers });
}

/** Build the URL for the exact owner and audience under test. */
export function path(ownerId: string, kind: MemoryIdentity['scopeKind'] = ScopeSample.Person)
{
  return `/api/memory/${memoryScopeId('acme', kind, ownerId)}`;
}

/** Start the disposable services and give each member a different set of rights. */
export async function setup()
{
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
      resourceType: ScopeSample.MemoryRead, resourceId: scopeId,
      granteeKind: MemberSample.Member, granteeId: 'bob', grantedBy: 'owner',
    });
    await write(assistantId!, 'assistant_notes', 'note');
  }
  await write('bob', 'person', 'own');
  await write('owner', 'person', 'private');
  await write('sales', 'group', 'shared');
  await write('bob', 'person', 'foreign', 'Foreign secret', { silo: 'foreign' });
  for (const target of [projection, groups, computers]) await runner.run(target);
  memory = { silo: 'acme', store: nats.store, db, binding,
    feed: { memberId: resolveMember }, keyDirectory: directory };
  memory.chat = { ...memory };
  app = buildServer(config, { memory });
}

/** Close Server and its dependencies before removing the temporary key directory. */
export async function cleanup()
{
  await app?.close();
  await storage?.close();
  await fga?.close();
  await nats?.close();
  if (directory) {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Create assistant notes with a grant for a specific member or team. */
export async function notes(assistantId: string, granteeKind: string = MemberSample.Member, granteeId: string = MemberSample.Bob)
{
  const created = await append(`assistant-${assistantId}`, 'assistant.created',
    { assistantId, kind: ScopeSample.Team, ownerId: 'sales' });
  const scopeId = memoryScopeId('acme', 'assistant_notes', assistantId);
  const granted = await append(grantStream('memory_read', scopeId), 'grant.given', {
    resourceType: ScopeSample.MemoryRead, resourceId: scopeId, granteeKind, granteeId,
    grantedBy: 'owner',
  });
  await write(assistantId, 'assistant_notes', 'note');
  for (const target of [projection, groups, computers]) await runner.run(target);
  return { created, granted, scopeId };
}

/** Start a private conversation that can be referenced as the source of a fact. */
export function createSourceConversation(conversationId: string)
{
  return append(`conversation-${conversationId}`, 'conversation.created', {
    conversationId, createdBy: 'bob', mode: directChatExample, participantIds: ['bob', 'owner'],
  });
}

/** Submit a statement as a member, including deliberate variations in the request. */
export function remember(owner: string, kind: MemoryIdentity['scopeKind'], commandId: string,
  member: string = MemberSample.Bob, options: RememberOptions = {})
{
  const { extra = {}, sessionExpiry = 2000000000 } = options;
  const session = { sub: `idp-${member}`, orgId: 'org-acme', roles: ['owner'],
    authTime: 1790856000, exp: sessionExpiry };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
  const payload = { commandId, text: 'A human statement', kind: FactSample.Fact, pinned: false,
    expiresAt: null, sources: [], dependsOn: [], ...extra };
  return app.inject({ method: 'POST', url: `${path(owner, kind)}/facts`, headers, payload });
}

/** Allow the test member to add notes for the named assistant. */
export async function writeGrant(assistantId: string)
{
  const scopeId = memoryScopeId('acme', 'assistant_notes', assistantId);
  await append(grantStream('memory_write', scopeId), 'grant.given', {
    resourceType: ScopeSample.MemoryWrite, resourceId: scopeId, granteeKind: MemberSample.Member,
    granteeId: 'bob', grantedBy: 'owner',
  });
}

/** Withdraw the expected revision, using the supplied member and optional invalid fields. */
export function forget(memoryId: string, commandId: string, expectedRevision = 1,
  owner: string = MemberSample.Bob, options: ForgetOptions = {})
{
  const { member = MemberSample.Bob, extra = {} } = options;
  const session = { sub: `idp-${member}`, orgId: 'org-acme', roles: ['owner', 'admin'],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
  const payload = { commandId, expectedRevision, ...extra };
  return app.inject({ method: 'POST',
    url: `${path(owner)}/facts/${memoryId}/forget`, headers, payload });
}

/** Create a personal fact and wait until the projection can serve it. */
export async function forgetTarget(label: string)
{
  const response = await remember('bob', 'person', `store-${label}`);
  strictEqual(response.statusCode, 200);
  await runner.run(projection);
  return response.json<{ memoryId: string }>().memoryId;
}

/** Choose the audience and install only the grants that the withdrawal should see. */
export async function sharedForgetTarget(kind: SharedForgetKind, label: string, rights: string = ScopeSample.Both)
{
  const ownerId = `forget-${kind}-${label}`;
  const teamId = `${ownerId}-team`;
  const scopeKind: MemoryIdentity['scopeKind'] = kind === ScopeSample.Group ? ScopeSample.Group : ScopeSample.AssistantNotes;
  const scopeId = memoryScopeId('acme', scopeKind, ownerId);
  const groupId = kind === ScopeSample.Group ? ownerId : teamId;
  if (kind !== ScopeSample.Personal || rights === ScopeSample.TeamGrants) {
    await append(`team-${groupId}`, 'team.created',
      { teamId: groupId, name: 'Forget tests', createdBy: 'owner' });
    await append(`team-${groupId}`, 'team.member_added',
      { teamId: groupId, memberId: 'bob', addedBy: 'owner' });
  }
  if (kind !== ScopeSample.Group) {
    const assistantOwner = kind === ScopeSample.Personal ? MemberSample.Bob : teamId;
    await append(`assistant-${ownerId}`, 'assistant.created',
      { assistantId: ownerId, kind, ownerId: assistantOwner });
  }
  for (const operation of ['read', 'write']) {
    if (rights !== ScopeSample.Both && rights !== ScopeSample.TeamGrants && rights !== operation) {
      continue;
    }
    const granteeKind = rights === ScopeSample.TeamGrants ? ScopeSample.Team : MemberSample.Member;
    let granteeId = 'bob';
    if (granteeKind === ScopeSample.Team) {
      granteeId = groupId;
    }
    await append(grantStream(`memory_${operation}`, scopeId), 'grant.given', {
      resourceType: `memory_${operation}`, resourceId: scopeId, granteeKind,
      granteeId, grantedBy: 'owner' });
  }
  await write(ownerId, scopeKind, 'target', 'Shared private memory');
  for (const target of [groups, computers, projection]) await runner.run(target);
  const url = path(ownerId, scopeKind);
  const audience = kind === ScopeSample.Personal ? { kind: ScopeSample.Person, ownerId: 'bob' }
    : { kind: ScopeSample.Group, ownerId: groupId };
  return { ownerId, scopeKind, scopeId, groupId, url, audience };
}

/** Request withdrawal of a shared fact through the member’s authenticated session. */
export function sharedForget(target: SharedForgetTarget, commandId: string = Scenario.Forget, member: string = MemberSample.Bob,
  memoryId: string = FactSample.Target)
{
  const session = { sub: `idp-${member}`, orgId: 'org-acme', roles: ['admin'],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
  const payload = { commandId, expectedRevision: 1 };
  return app.inject({ method: 'POST', url: `${target.url}/facts/${memoryId}/forget`,
    headers, payload });
}

/** Remove a grant, leaving it unapplied when a test needs to exercise a delay. */
export async function revokeShared(target: SharedForgetTarget, operation: string = ScopeSample.Write, apply = true)
{
  const resourceType = `memory_${operation}`;
  return append(grantStream(resourceType, target.scopeId), 'grant.revoked', {
    resourceType, resourceId: target.scopeId, granteeKind: MemberSample.Member, granteeId: 'bob',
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
