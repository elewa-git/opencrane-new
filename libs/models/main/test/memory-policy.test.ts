/** @file Check the model decisions made when the Memory tool policy changes. */
import { expect, it, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { natsFixture } from '@opencrane/event-store/testing';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { memoryPolicyLocator, memoryRecallCatalogue } from '@opencrane/events/memory-recall';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { readToolPolicy, toolPolicyFromRows } from '../src/tool-policy.ts';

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
