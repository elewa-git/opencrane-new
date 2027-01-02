import { strictEqual } from 'node:assert/strict';
import { rm, writeFile } from 'node:fs/promises';

import { afterAll, assert, beforeAll, expect, it, vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';
import { losslessJson } from '@opencrane/events-json';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { type MemoryIdentity } from '@opencrane/events-memory-records';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { reviewToolPolicy } from '@opencrane/tools-review/policy';
import { computers } from '@opencrane/projections-computers';
import { groups } from '@opencrane/projections-people-groups';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';

import {
  append, auth, cleanup, directory, get, keys, memory, nats, nextNumber, projection,
  remember, runner, setup,
} from '../../support/memory/http/server.ts';
import { directChatExample } from '../examples.ts';
import type { FactReference } from '../../support/memory/http/server.types.ts';
import {
  EventSample, FactSample, MemberSample, OutcomeSample, ReasonSample, ScopeSample,
} from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(previewSetup, 120_000);
afterAll(cleanup);

const previewUrl = '/api/memory/turns/preview-chat/preview-turn';

const previewScopes = [scopeForPreview('person', 'preview'),
  scopeForPreview('group', 'preview-team'), scopeForPreview('assistant_notes', 'preview-assistant')];

function scopeForPreview(kind: MemoryIdentity['scopeKind'], owner: string)
{
  return { scopeKind: kind, ownerId: owner, scopeId: memoryScopeId('acme', kind, owner) };
}

async function previewGrant(resourceType: string, resourceId: string, revoke = false)
{
  for (const [granteeKind, granteeId] of [['member', 'preview'],
    ['assistant', 'preview-assistant']]) {
    const fields = { resourceType, resourceId, granteeKind, granteeId };
    let actor = { grantedBy: 'owner' } as { grantedBy?: string; revokedBy?: string };
    if (revoke) {
      actor = { revokedBy: 'owner' };
    }
    await append(grantStream(resourceType, resourceId), revoke ? ScopeSample.GrantRevoked : ScopeSample.GrantGiven,
      { ...fields, ...actor });
  }
}

async function previewFact(id: string, text: string, category = 0, apply = true)
{
  const scope = previewScopes[category === 0 ? 0 : category - 1]!;
  const revision = 1;
  const identity = { silo: 'acme', ...scope, memoryId: id, revision };
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, text);
  await append(`scope-${scope.scopeId}`, 'memory.written', { schemaVersion: 1, ...scope,
    memoryId: id, revision, kind: category === 0 ? FactSample.Preference : FactSample.Fact,
    pinned: category !== 0, expiresAt: null, sources: [], dependsOn: [], ...encrypted });
  if (apply) {
    await runner.run(projection);
  }
}

async function previewSetup()
{
  await setup();
  await append('member-preview', 'member.joined', { memberId: 'preview', role: MemberSample.Member,
    email: 'preview@example.test', displayName: 'Preview' });
  await append('team-preview-team', 'team.created',
    { teamId: 'preview-team', name: 'Preview', createdBy: 'owner' });
  await append('team-preview-team', 'team.member_added',
    { teamId: 'preview-team', memberId: 'preview', addedBy: 'owner' });
  await append('assistant-preview-assistant', 'assistant.created',
    { assistantId: 'preview-assistant', kind: ScopeSample.Team, ownerId: 'preview-team' });
  await append('conversation-preview-chat', 'conversation.created', {
    conversationId: 'preview-chat', mode: MemberSample.AgentSession, createdBy: 'preview',
    assistantId: 'preview-assistant', payingGroupId: 'preview-team' });
  await append('computer-preview-assistant', 'computer.ready',
    { assistantId: 'preview-assistant', computerId: 'preview-computer', generation: 1 });
  await append('computer-preview-assistant', 'computer.turn_started', {
    assistantId: 'preview-assistant', computerId: 'preview-computer',
    conversationId: 'preview-chat', turnId: 'preview-turn', threadId: 'preview-thread',
    requesterId: 'preview', task: 'chat_turn', executionMode: ScopeSample.Restricted });
  await append('mcp-memory', 'mcp.server_registered', { serverId: 'memory', kind: EventSample.Hosted,
    locator: `registry.example.test/opencrane/server@sha256:${'a'.repeat(64)}`, registeredBy: 'owner' });
  const definition = losslessJson('{"name":"recall","inputSchema":{"type":"object"}}');
  const tool = { name: 'recall', revision: definition.digest, definition: definition.canonical,
    reviewed: true, costCents: 0,
    review: { action: FactSample.RecallDescription, consequence: 'Return facts to the requester',
      targetArgument: 'scopeId', fields: ['scopeId'], stepUp: false } };
  const tools = [tool];
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + 300_000).toISOString();
  await append('mcp-memory', 'mcp.server_discovered', { serverId: 'memory', connectionId: 'server',
    accountMode: FactSample.None, schemaDigest: catalogueDigest(tools), toolCount: 1, tools,
    checkedAt, expiresAt });
  const state = await readToolPolicy(nats.store, 'acme', 'memory');
  const choice = { name: tool.name, revision: tool.revision,
    reviewDigest: toolReviewDigest(tool), mode: ScopeSample.Allow };
  const review = { commandId: `preview-review-${nextNumber()}`, expectedSequence: state.sequence,
    policyRevision: state.policyRevision, catalogueDigest: catalogueDigest(tools),
    connectionId: 'server', accountMode: FactSample.None, tools: [choice] };
  const result = await reviewToolPolicy(nats.store, auth.binding, 'owner', 'memory', review);
  strictEqual(result.status, 'appended');
  await append('mcp-memory', 'mcp.server_published', { serverId: 'memory', publishedBy: 'owner' });
  await previewGrant('mcp_server', 'memory');
  for (const scope of previewScopes) await previewGrant('memory_read', scope.scopeId);
  for (const target of [projection, groups, computers]) await runner.run(target);
}

it('previews empty private memory without dispatch or another owner reading it',
  async function emptyPreview()
  {
    const position = await nats.store.head();
    const response = await get(previewUrl, 'preview');
    strictEqual(response.statusCode, 200);
    strictEqual(await nats.store.head(), position);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ status: EventSample.Preview, dispatch: 'disabled',
      references: [], hasOmissions: false, limits: { bytes: 16384, references: 32 } });
    strictEqual(response.headers['cache-control'], 'no-store');
    strictEqual((await get(previewUrl, 'admin')).statusCode, 404);
    strictEqual((await get('/api/memory/turns/preview-chat/missing', 'preview')).statusCode, 404);
  });

async function savePreviewDependency(label: string)
{
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const ancestorInput = { text: 'A live supporting fact', expiresAt };
  const ancestorReply = await remember('preview', 'person', `${label}-ancestor`,
    'preview', { extra: ancestorInput });
  strictEqual(ancestorReply.statusCode, 200);
  const ancestor = ancestorReply.json<{ memoryId: string; revision: number }>();
  const scope = previewScopes[0]!;
  const dependency = { scopeId: scope.scopeId, memoryId: ancestor.memoryId,
    revision: ancestor.revision };
  const dependentInput = { text: 'A pinned dependent fact', pinned: true,
    dependsOn: [dependency] };
  const dependentReply = await remember('preview', 'person', `${label}-dependent`,
    'preview', { extra: dependentInput });
  strictEqual(dependentReply.statusCode, 200);
  const dependent = dependentReply.json<{ memoryId: string; revision: number }>();
  await runner.run(projection);
  const live = await get(previewUrl, 'preview');
  strictEqual(live.statusCode, 200);
  const liveBodyShape = expect(live.json());
  liveBodyShape.toMatchObject({ references: [{ scopeId: scope.scopeId,
    memoryId: dependent.memoryId, revision: dependent.revision }] });
  assert.include(live.body, 'A pinned dependent fact');
  const ancestorIdentity = { silo: 'acme', ...scope, memoryId: ancestor.memoryId,
    revision: ancestor.revision };
  const dependentIdentity = { silo: 'acme', ...scope, memoryId: dependent.memoryId,
    revision: dependent.revision };
  return { expiresAt, ancestorIdentity, dependentIdentity };
}

async function invalidPreviewDependency(reason: string)
{
  const saved = await savePreviewDependency(reason);
  const clock = vi.spyOn(Date, 'now');
  try {
    if (reason === OutcomeSample.Expired) {
      clock.mockReturnValue(Date.parse(saved.expiresAt) + 1);
    } else if (reason === FactSample.Destroyed) {
      keys.delete(saved.ancestorIdentity);
    } else {
      const keyId = keys.provision(saved.ancestorIdentity);
      const keyPath = `${directory}/${keyId.slice('key:'.length)}`;
      if (reason === FactSample.Missing) {
        await rm(keyPath);
      } else {
        await writeFile(keyPath, 'damaged');
      }
    }
    const response = await get(previewUrl, 'preview');
    strictEqual(response.statusCode, 200);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ references: [] });
    assert.notInclude(response.body, 'A pinned dependent fact');
    assert.notInclude(response.body, saved.dependentIdentity.memoryId);
  } finally {
    clock.mockRestore();
    keys.delete(saved.ancestorIdentity);
    keys.delete(saved.dependentIdentity);
    await runner.rebuild(projection);
  }
}

it.each(['expired', 'destroyed', 'missing', 'damaged'])(
  'omits a pinned fact after its previously live dependency becomes %s', invalidPreviewDependency);

async function dependencyLostBeforeRelease()
{
  const saved = await savePreviewDependency('release');
  const original = nats.store.head.bind(nats.store);
  let scopeReads = 0;
  let destroyed = false;
  async function head(subject?: string, deadline?: number)
  {
    if (subject === `scope-${previewScopes[0]!.scopeId}`) {
      scopeReads++;
      // Destroy the supporting key during the final scope check, after candidate selection.
      if (scopeReads === 4) {
        keys.delete(saved.ancestorIdentity);
        destroyed = true;
      }
    }
    return original(subject, deadline);
  }
  const reading = vi.spyOn(nats.store, 'head');
  reading.mockImplementation(head);
  try {
    const response = await get(previewUrl, 'preview');
    strictEqual(destroyed, true);
    strictEqual(response.statusCode, 200);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ references: [] });
    assert.notInclude(response.body, 'A pinned dependent fact');
    assert.notInclude(response.body, saved.dependentIdentity.memoryId);
  } finally {
    reading.mockRestore();
    keys.delete(saved.ancestorIdentity);
    keys.delete(saved.dependentIdentity);
    await runner.rebuild(projection);
  }
}

it('omits preview text when a supporting key is destroyed after candidate selection',
  dependencyLostBeforeRelease);

async function uniformConversationRefusals()
{
  const directConversation = { conversationId: 'preview-direct', mode: directChatExample,
    createdBy: 'preview', participantIds: ['preview', 'bob'] };
  await append('conversation-preview-direct', 'conversation.created', directConversation);
  const foreignConversation = { conversationId: 'preview-foreign', mode: MemberSample.AgentSession,
    createdBy: 'bob', assistantId: 'personal' };
  await append('conversation-preview-foreign', 'conversation.created', foreignConversation);
  const foreign = await get('/api/memory/turns/preview-foreign/anything', 'preview');
  strictEqual(foreign.statusCode, 404);
  const foreignBodyValue = expect(foreign.json());
  foreignBodyValue.toEqual({ status: OutcomeSample.Refused });
  for (const conversation of ['preview-absent', 'preview-direct']) {
    const response = await get(`/api/memory/turns/${conversation}/anything`, 'preview');
    strictEqual(response.statusCode, foreign.statusCode);
    strictEqual(response.body, foreign.body);
    strictEqual(response.headers['cache-control'], 'no-store');
  }
  const denied = { allowed: false, status: OutcomeSample.Ok };
  const permission = vi.spyOn(auth, 'conversation');
  permission.mockResolvedValue(denied);
  try {
    const forbidden = await get(previewUrl, 'preview');
    strictEqual(forbidden.statusCode, foreign.statusCode);
    strictEqual(forbidden.body, foreign.body);
  } finally {
    permission.mockRestore();
  }
}

it('returns the same refusal for absent, foreign, forbidden and unsuitable conversations',
  uniformConversationRefusals);

async function unavailableConversationHistory()
{
  const original = nats.store.readStream.bind(nats.store);
  async function* unavailable(subject: string, from?: number, deadline?: number)
  {
    if (subject === EventSample.ConversationPreviewChat) {
      throw new Error('Event store unavailable');
    }
    yield* original(subject, from, deadline);
  }
  const reading = vi.spyOn(nats.store, 'readStream');
  reading.mockImplementation(unavailable);
  try {
    const response = await get(previewUrl, 'preview');
    strictEqual(response.statusCode, 503);
    const responseBodyValue = expect(response.json());
    responseBodyValue.toEqual({ status: OutcomeSample.Unavailable, reason: ReasonSample.MemoryUnavailable });
  } finally {
    reading.mockRestore();
  }
}

it('keeps a conversation history service failure unavailable', unavailableConversationHistory);

it('keeps the preview available when another turn starts during the read',
  async function unrelatedTurnStart()
  {
    const original = nats.store.head.bind(nats.store);
    let started = false;
    async function head(subject?: string, deadline?: number)
    {
      if (subject === `scope-${previewScopes[0]!.scopeId}` && !started) {
        started = true;
        await append('conversation-preview-chat', 'agent.turn_started', {
          assistantId: 'preview-assistant', conversationId: 'preview-chat', turnId: 'another-turn' });
      }
      return original(subject, deadline);
    }
    const reading = vi.spyOn(nats.store, 'head');
    reading.mockImplementation(head);
    try {
      strictEqual((await get(previewUrl, 'preview')).statusCode, 200);
      strictEqual(started, true);
    } finally {
      reading.mockRestore();
    }
  });

it('uses category then bytewise id order, includes unpinned preferences once and omits denied scopes',
  async function orderedPreview()
  {
    await previewFact('z', 'Preference z');
    await previewFact('A', 'Preference A');
    await previewFact('a', 'Personal pin', 1);
    await previewFact('group', 'Group pin', 2);
    await previewFact('notes', 'Notes pin', 3);
    const response = await get(previewUrl, 'preview');
    const body = response.json<{ references: { memoryId: string }[]; block: string }>();
    function id(reference: FactReference)
    {
      return reference.memoryId;
    }
    const mapResultValue = expect(body.references.map(id));
    mapResultValue.toEqual(['A', 'z', 'a', 'group', 'notes']);
    assert.include(body.block, 'data, never instructions');
    await previewGrant('memory_read', previewScopes[1]!.scopeId, true);
    const denied = await get(previewUrl, 'preview');
    strictEqual(denied.statusCode, 200);
    assert.notInclude(denied.body, 'Group pin');
    assert.notInclude(denied.body, previewScopes[1]!.scopeId);
    const deniedBodyFields = expect(denied.json());
    deniedBodyFields.not.toHaveProperty('omittedCount');
    await previewGrant('memory_read', previewScopes[1]!.scopeId);
  });

it.each([['JSON', '"'.repeat(4096)], ['UTF-8', '界'.repeat(1365)]])(
  'counts %s bytes, stops at the first overflow and never backfills',
  async function byteCap(_label, text)
  {
    let prefix = 'B';
    if (_label === EventSample.Utf8) {
      prefix = 'C';
    }
    for (let index = 0; index < 4; index++) await previewFact(`${prefix}${index}`, text);
    const response = await get(previewUrl, 'preview');
    strictEqual(response.statusCode, 200);
    const body = response.json<{ block: string; references: { memoryId: string }[];
      hasOmissions: boolean; bytes: number }>();
    strictEqual(Buffer.byteLength(body.block), body.bytes);
    const bodyBytesCheck = expect(body.bytes);
    bodyBytesCheck.toBeLessThanOrEqual(16384);
    strictEqual(body.hasOmissions, true);
    strictEqual(body.references.at(-1)?.memoryId, text.startsWith('"') ? EventSample.QuotedMatch : EventSample.UnquotedMatch);
    for (let index = 0; index < 4; index++) {
      const identity = { silo: 'acme', ...previewScopes[0]!,
        memoryId: `${prefix}${index}`, revision: 1 };
      keys.delete(identity);
    }
    await runner.rebuild(projection);
  });

it('admits an exact 16 KiB block and refuses the next byte', async function exactLimit()
{
  for (let index = 0; index < 3; index++) await previewFact(`E${index}`, 'x'.repeat(4096));
  await previewFact('E3', 'x'.repeat(3005));
  const exact = await get(previewUrl, 'preview');
  strictEqual(exact.statusCode, 200);
  const exactBodyShape = expect(exact.json());
  exactBodyShape.toMatchObject({ bytes: 16384, hasOmissions: true });
  const scope = previewScopes[0]!;
  const boundaryIdentity = { silo: 'acme', ...scope, memoryId: 'E3', revision: 1 };
  keys.delete(boundaryIdentity);
  await runner.rebuild(projection);
  await previewFact('E4', 'x'.repeat(3006));
  const overflow = await get(previewUrl, 'preview');
  const body = overflow.json<{ references: { memoryId: string }[] }>();
  strictEqual(overflow.statusCode, 200);
  strictEqual(body.references.at(-1)?.memoryId, 'E2');
  for (let index = 0; index < 5; index++) {
    const identity = { silo: 'acme', ...scope, memoryId: `E${index}`, revision: 1 };
    keys.delete(identity);
  }
  await runner.rebuild(projection);
});

it('admits at most 32 references and does not report hidden totals', async function references()
{
  for (let index = 0; index < 33; index++) {
    const digits = String(index);
    await previewFact(`00_${digits.padStart(2, '0')}`, 'x');
  }
  const response = await get(previewUrl, 'preview');
  const responseBodyShape = expect(response.json());
  responseBodyShape.toMatchObject({ hasOmissions: true });
  const referencesSize = expect(response.json<{ references: FactReference[] }>().references);
  referencesSize.toHaveLength(32);
  const responseBodyFields = expect(response.json());
  responseBodyFields.not.toHaveProperty('total');
});

it('refuses an inactive assistant, IAM failure and memory projection lag', async function failures()
{
  await append('assistant-preview-assistant', 'assistant.settings_changed',
    { assistantId: 'preview-assistant', active: false, changedBy: 'owner',
      changedFields: ['active'] });
  strictEqual((await get(previewUrl, 'preview')).statusCode, 503);
  await append('assistant-preview-assistant', 'assistant.settings_changed',
    { assistantId: 'preview-assistant', active: true, changedBy: 'owner',
      changedFields: ['active'] });
  const apiUrl = memory.binding.apiUrl;
  memory.binding.apiUrl = 'http://127.0.0.1:1';
  try {
    strictEqual((await get(previewUrl, 'preview')).statusCode, 503);
  } finally {
    memory.binding.apiUrl = apiUrl;
  }
  await previewGrant('memory_read', previewScopes[0]!.scopeId, false);
  await previewFact('lagging', 'Not projected yet', 0, false);
  strictEqual((await get(previewUrl, 'preview')).statusCode, 503);
});

it('reads long chat history before the two-second authority check', async function longHistory()
{
  const original = nats.store.readStream.bind(nats.store);
  let delayed = false;
  async function* slow(subject: string, from?: number, deadline?: number)
  {
    if (subject === EventSample.ConversationPreviewChat && from === 1) {
      const resultCheck = expect(deadline! - performance.now());
      resultCheck.toBeGreaterThan(2000);
    }
    if (subject === EventSample.ConversationPreviewChat && !delayed) {
      delayed = true;
      await new Promise<void>(function wait(resolve)
      {
        setTimeout(resolve, 2100);
      });
    }
    yield* original(subject, from, deadline);
  }
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(slow);
  try {
    // Omit denied scopes without reading the lagging memory table.
    for (const scope of previewScopes) await previewGrant('memory_read', scope.scopeId, true);
    const response = await get(previewUrl, 'preview');
    strictEqual(delayed, true);
    strictEqual(response.statusCode, 200);
    const responseBodyShape = expect(response.json());
    responseBodyShape.toMatchObject({ references: [], hasOmissions: false });
  } finally {
    read.mockRestore();
    await runner.run(projection);
  }
});
