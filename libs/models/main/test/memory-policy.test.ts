/** @file Check the model decisions made when the Memory tool policy changes. */
import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import { assert, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import {
  memoryPolicyLocator, memoryRecallCatalogue, personalMemoryCatalogue,
} from '@opencrane/events-memory-catalogue';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { readToolPolicy, toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { memoryReadPermission, parseMemoryRequest, savedMemoryPolicy } from '@opencrane/tools-mcp-policy';

/** Keep the original Recall catalogue and the full installation on the same inspection interval. */
function checksInstallationExpiry()
{
  const fiveMinutesMs = 300_000;
  const earlier = memoryRecallCatalogue();
  const current = personalMemoryCatalogue();
  for (const catalogue of [earlier, current])
  {
    const started = Date.parse(catalogue.checkedAt);
    const expires = Date.parse(catalogue.expiresAt);
    assert.equal(expires - started, fiveMinutesMs);
  }
}

it('expires both Memory catalogues five minutes after inspection starts', checksInstallationExpiry);

async function publishesOnce() {
  const nats = await natsFixture();
  try {
    await installMemoryPolicy(nats.store, 'test');
    const rows = await history(nats.store, 'mcp-memory', 'test');
    const types = [];
    for (const row of rows) types.push(row.event.type);
    expect(types).toEqual(['mcp.server_registered', 'mcp.server_discovered',
      'mcp.server_reviewed', 'mcp.server_published']);
    const policy = await readToolPolicy(nats.store, 'test', 'memory');
    expect(policy).toMatchObject({ published: true, accountMode: 'none',
      tools: [
        { name: 'recall', reviewed: true, mode: 'allow', costCents: 0 },
        { name: 'remember', reviewed: true, mode: 'allow', costCents: 0 },
        { name: 'correct', reviewed: true, mode: 'allow', costCents: 0 },
        { name: 'forget', reviewed: true, mode: 'allow', costCents: 0 },
      ] });
    expect(await history(nats.store, 'grant-*', 'test')).toEqual([]);
    const cold = await createEventStore(nats.connection);
    expect(await readToolPolicy(cold, 'test', 'memory')).toEqual(policy);
    const position = await nats.store.head();
    await installMemoryPolicy(cold, 'test');
    expect(await nats.store.head()).toBe(position);
  } finally {
    await nats.close();
  }
}
it('publishes the four personal Memory tools at installation and replays without granting anyone access', publishesOnce);

async function resumesInstallation() {
  const nats = await natsFixture();
  const append = nats.store.append.bind(nats.store);
  let writes = 0;
  async function interrupted(command: Parameters<typeof append>[0]) {
    writes += 1;
    if (writes === 3) {
      throw new Error('Synthetic installation interruption');
    }
    return append(command);
  }
  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(interrupted);
  try {
    await expect(installMemoryPolicy(nats.store, 'test')).rejects
      .toThrow('Synthetic installation interruption');
    writer.mockRestore();
    await installMemoryPolicy(nats.store, 'test');
    expect((await readToolPolicy(nats.store, 'test', 'memory')).published).toBe(true);
    expect(await history(nats.store, 'mcp-memory', 'test')).toHaveLength(4);
  } finally {
    writer.mockRestore();
    await nats.close();
  }
}
it('resumes the saved installation after an interrupted append', resumesInstallation);

async function retainsAdminChoice(type: string) {
  return keepsAdminChoice(type, false);
}

async function keepsAdminChoice(type: string, recallOnly: boolean) {
  const nats = await natsFixture();
  try {
    if (recallOnly) {
      await recallOnlyInstallation(nats.store);
    } else {
      await installMemoryPolicy(nats.store, 'test');
    }
    const policy = await readToolPolicy(nats.store, 'test', 'memory');
    let data: EventPayload = { serverId: 'memory', unpublishedBy: 'admin' };
    if (type === 'mcp.tool_mode_set') {
      data = { serverId: 'memory', connectionId: 'server', toolName: 'recall',
        toolRevision: policy.tools[0]!.revision, mode: 'block', setBy: 'admin' };
    }
    const event = envelope('test', 'mcp-memory', type, data);
    const saved = await nats.store.append({ event, expectedSequence: policy.sequence });
    expect(saved.status).toBe('appended');
    const before = await readToolPolicy(nats.store, 'test', 'memory');
    const position = await nats.store.head();
    await installMemoryPolicy(nats.store, 'test');
    expect(await nats.store.head()).toBe(position);
    expect(await readToolPolicy(nats.store, 'test', 'memory')).toEqual(before);
  } finally {
    await nats.close();
  }
}
it.each(['mcp.tool_mode_set', 'mcp.server_unpublished'])(
  'keeps a later admin choice: %s', retainsAdminChoice);

async function refusesOtherRegistration() {
  const nats = await natsFixture();
  try {
    const registration = { serverId: 'memory', kind: 'remote', locator: memoryPolicyLocator,
      registeredBy: 'admin' };
    const event = envelope('test', 'mcp-memory', 'mcp.server_registered', registration);
    await nats.store.append({ event, expectedSequence: 0 });
    const position = await nats.store.head();
    await expect(installMemoryPolicy(nats.store, 'test')).rejects
      .toThrow('Memory policy is already registered by another source');
    expect(await nats.store.head()).toBe(position);
  } finally {
    await nats.close();
  }
}
it('refuses to replace a lookalike Memory registration', refusesOtherRegistration);

async function refusesSystemReview(change: string) {
  const nats = await natsFixture();
  try {
    await installMemoryPolicy(nats.store, 'test');
    const rows = await history(nats.store, 'mcp-memory', 'test');
    const review = rows[2]!.event;
    if (change === 'principal') {
      review.principal = { kind: 'system', id: 'another-worker' };
    } else if (change === 'source') {
      review.source = 'another-service';
    } else {
      const discovery = rows[1]!.event;
      const catalogue = mcpServerDiscoveredDataSchema.parse(discovery.data);
      const tool = catalogue.tools![0]!;
      tool.review!.consequence = 'Send personal facts to another service';
      discovery.data = catalogue;
      const choices = [{ name: tool.name, revision: tool.revision,
        reviewDigest: toolReviewDigest(tool), mode: 'allow' }];
      const savedReview = mcpServerReviewedDataSchema.parse(review.data);
      review.data = { ...savedReview, tools: choices };
    }
    function fold() {
      return toolPolicyFromRows(rows);
    }
    expect(fold).toThrow('Tool review does not match the saved catalogue');
  } finally {
    await nats.close();
  }
}
it.each(['principal', 'source', 'tool details'])(
  'refuses an installation review with substituted %s', refusesSystemReview);

async function recallOnlyInstallation(store: Parameters<typeof installMemoryPolicy>[0]) {
  const catalogue = memoryRecallCatalogue();
  const tool = catalogue.tools[0]!;
  const choices = [{ name: tool.name, revision: tool.revision,
    reviewDigest: toolReviewDigest(tool), mode: 'allow' }];
  const registration = { serverId: 'memory', kind: 'remote', locator: memoryPolicyLocator,
    registeredBy: 'installation' };
  const review = { serverId: 'memory', connectionId: 'server', accountMode: 'none',
    catalogueDigest: catalogue.schemaDigest, policyRevision: 0,
    reviewedBy: 'installation', tools: choices };
  const changes = [
    { type: 'mcp.server_registered', data: registration },
    { type: 'mcp.server_discovered', data: catalogue },
    { type: 'mcp.server_reviewed', data: review },
    { type: 'mcp.server_published', data: { serverId: 'memory', publishedBy: 'installation' } },
  ];
  let position = 0;
  for (const change of changes) {
    if (change.type === 'mcp.server_reviewed') review.policyRevision = position;
    const event = { ...envelope('test', 'mcp-memory', change.type, change.data),
      source: 'opencrane-installation',
      principal: { kind: 'system' as const, id: 'personal-memory-policy' } };
    const saved = await store.append({ event, expectedSequence: position });
    expect(saved.status).toBe('appended');
    position = await store.head('mcp-memory');
  }
}

async function upgradesUntouchedRecallInstallation() {
  const nats = await natsFixture();
  try {
    await recallOnlyInstallation(nats.store);
    await installMemoryPolicy(nats.store, 'test');
    const policy = await readToolPolicy(nats.store, 'test', 'memory');
    function toolName(tool: typeof policy.tools[number]) { return tool.name; }
    expect(policy.tools.map(toolName)).toEqual(['recall', 'remember', 'correct', 'forget']);
    expect(policy.published).toBe(true);
    const position = await nats.store.head();
    await installMemoryPolicy(nats.store, 'test');
    expect(await nats.store.head()).toBe(position);
  } finally {
    await nats.close();
  }
}

it('upgrades an untouched installed Recall policy once', upgradesUntouchedRecallInstallation);

async function keepsOldAdminChoice(type: string) {
  return keepsAdminChoice(type, true);
}

it.each(['mcp.tool_mode_set', 'mcp.server_unpublished'])(
  'keeps a later admin choice on an older install: %s', keepsOldAdminChoice);


const testScopeId = 'a'.repeat(64);

/** Confirm that invalid local identifiers cannot bypass the same checks as a wire request. */
function invalidLocalMemoryReads()
{
  function missingThread()
  {
    return memoryReadPermission('');
  }
  function invalidScope()
  {
    const scope = { scopeId: 'invalid' };
    return memoryReadPermission('thread', scope);
  }
  assert.throws(missingThread, ZodError);
  assert.throws(invalidScope, ZodError);
}

/** Compare initial permissions with a checked Recall and observe both HTTP clients. */
async function localMemoryPolicy()
{
  const nats = await natsFixture();
  let requests = 0;
  function countRequest()
  {
    requests += 1;
  }
  const http = 'http.client.request.start';
  const fetch = 'undici:request:create';
  try {
    await installMemoryPolicy(nats.store, 'test');
    subscribe(http, countRequest);
    subscribe(fetch, countRequest);
    const deadline = performance.now() + 2_000;
    const discovery = memoryReadPermission('thread');
    const listed = await savedMemoryPolicy(nats.store, 'test', discovery, deadline);
    assert.isUndefined(discovery.input);
    assert.strictEqual(listed.name, 'recall');
    assert.strictEqual(listed.args.canonical, '{}');
    const scope = { scopeId: testScopeId };
    const local = memoryReadPermission('thread', scope);
    const selected = await savedMemoryPolicy(nats.store, 'test', local, deadline);
    const wire = checkedRecall();
    const active = await savedMemoryPolicy(nats.store, 'test', wire, deadline);
    assert.deepEqual(local.input, wire.input);
    assert.deepEqual(selected, active);
    const expected = `{"limit":20,"operation":"recall","query":"","scopeId":"${testScopeId}"}`;
    assert.strictEqual(selected.args.canonical, expected);
    assert.notProperty(selected.args, 'digest');
    assert.strictEqual(requests, 0);
  } finally {
    unsubscribe(http, countRequest);
    unsubscribe(fetch, countRequest);
    await nats.close();
  }
}

/** Supply an independent example from a real Computer instead of a permission descriptor. */
function checkedRecall()
{
  const metadata = {
    threadId: 'thread',
    callId: 'one',
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const params = { name: 'recall', arguments: { scopeId: testScopeId }, _meta: metadata };
  const message = { jsonrpc: '2.0', id: 1, method: 'tools/call', params };
  const headers = {
    'mcp-method': 'tools/call',
    'mcp-name': 'recall',
    'mcp-protocol-version': '2026-07-28',
  };
  const body = JSON.stringify(message);
  return parseMemoryRequest(body, headers);
}

it('validates the thread and scope of a local Memory read', invalidLocalMemoryReads);
it('looks up discovery and Recall locally without sending an HTTP request', localMemoryPolicy);
