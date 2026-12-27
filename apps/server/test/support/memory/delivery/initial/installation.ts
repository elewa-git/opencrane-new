/** @file Provide an isolated private scope and the changes that could invalidate its initial input. */

import { afterEach, beforeEach, vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';
import { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { fixture, reviewCatalogue } from '@opencrane/models-runtime-fixture';
import { catalogueEvidence, toolEvidence } from '@opencrane/models-runtime-fixture/catalogue';
import { computers } from '@opencrane/projections-computers';
import { groups } from '@opencrane/projections-people-groups';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { prepareInitialMemory } from '@opencrane/memory-initial-delivery/delivery';
import type { MemoryOptions } from '@opencrane/memory/access/types';

import { personalMemoryKeysFixture } from '../personal-memory-keys.ts';
import {
  canary, claims, scopeId,
} from '../initial-delivery-example.ts';
import {
  ActorId, GrantResource, SharedEvent, MessageField, Execution, AccessRole,
} from '../../../../conversations/examples.ts';
import { DeliveryExample } from '../../../../memory/delivery/examples.ts';
import { NativeTool } from '../../../../memory/tools/native-examples.ts';
import { correction, removal } from '../../../../memory/withdrawal/examples.ts';
import { InitialExample, InitialTiming } from './examples.ts';

/** Run model calls through a test installation with its own event store and budget. */
export let setup: Awaited<ReturnType<typeof fixture>>;

/** Provide permissions and projections for the selected personal scope. */
export let options: MemoryOptions;

/** Give this requester an isolated directory of Memory encryption keys. */
export let keys: ReturnType<typeof personalMemoryKeysFixture>;

/** Identify the private turn’s requester. */
function memberId()
{
  return Promise.resolve(ActorId.Alice);
}

/** Create a restricted turn with a reviewed Memory catalogue and current grants. */
async function start()
{
  setup = await fixture(2000, 20000, false, 'gpt-6-luna', false, 'manual', 'sales', Execution.Restricted);
  await setup.stopDispatch();
  await setup.runtime.stop();
  const tool = toolEvidence({ name: NativeTool.Recall, reviewed: true, costCents: 0 });
  await setup.append(DeliveryExample.Catalogue, 'mcp.server_registered',
    { serverId: DeliveryExample.Server, kind: InitialExample.Hosted,
    registeredBy: ActorId.Alice, locator: `registry.example.test/memory@sha256:${'a'.repeat(64)}` });
  await setup.append(DeliveryExample.Catalogue, 'mcp.server_discovered', { serverId: DeliveryExample.Server,
    connectionId: 'server', accountMode: NativeTool.NoAccount, ...catalogueEvidence([tool]) });
  await reviewCatalogue(setup, DeliveryExample.Server);
  await setup.append(DeliveryExample.Catalogue, 'mcp.tool_mode_set', { serverId: DeliveryExample.Server,
    connectionId: 'server', toolName: NativeTool.Recall, toolRevision: tool.revision,
    mode: NativeTool.Allow, setBy: ActorId.Alice });
  await setup.append(DeliveryExample.Catalogue, 'mcp.server_published',
    { serverId: DeliveryExample.Server, publishedBy: ActorId.Alice });
  const resources = [
    [GrantResource.ToolServer, DeliveryExample.Server],
    [DeliveryExample.Read, scopeId],
  ] as const;
  const recipients = [
    [AccessRole.Member, ActorId.Alice],
    [NativeTool.Assistant, NativeTool.Assistant],
  ] as const;
  for (const [resourceType, resourceId] of resources) {
    for (const [granteeKind, granteeId] of recipients) {
      const saved = await setup.append(grantStream(resourceType, resourceId), 'grant.given',
        { resourceType, resourceId, granteeKind, granteeId, grantedBy: ActorId.Alice });
      await setup.auth.handler.handle(saved, setup.db);
    }
  }
  keys = personalMemoryKeysFixture();
  options = { silo: 'test', store: setup.nats.store, db: setup.db, binding: setup.binding,
    keyDirectory: keys.directory, feed: { memberId } };
  const memory = memoryKeys(keys.directory);
  for (const projection of [groups, computers, memoryProjection({ decrypt: memory.decrypt })]) {
    await setup.runner.initialise(projection);
    await setup.runner.run(projection);
  }
}

/** Release the installation and any temporary permission checks. */
async function close()
{
  vi.restoreAllMocks();
  await setup?.close();
}

/** Create the personal scope before each selected test and release it afterwards. */
export function useInitialMemory()
{
  beforeEach(start, InitialTiming.SetupTimeoutMs);
  afterEach(close);
}

/** Store an encrypted preference and run the projection that makes it readable. */
export async function fact(memoryId: string = DeliveryExample.Fact, text = canary,
  expiresAt: string | null = null)
{
  const keys = memoryKeys(options.keyDirectory!);
  const identity = { silo: 'test', scopeId, scopeKind: NativeTool.Person,
    ownerId: ActorId.Alice, memoryId, revision: 1 };
  keys.provision(identity);
  await setup.append(`scope-${scopeId}`, 'memory.written', { scopeId, scopeKind: NativeTool.Person,
    ownerId: ActorId.Alice,
    memoryId, revision: 1, schemaVersion: 1,
    kind: NativeTool.Preference, pinned: true, expiresAt, sources: [], dependsOn: [],
    ...keys.encrypt(identity, text) });
  await setup.runner.run(memoryProjection({ decrypt: keys.decrypt }));
}

/** Ask for an initial block without exposing the selected text. */
export function prepare()
{
  return prepareInitialMemory(options, claims);
}

/** Read the turn’s saved context using the given event reader. */
export async function state(store = options.store)
{
  const chat = await readChatFacts(store, 'test', 'conversation', 'turn');
  return chat.memoryContext;
}

/** Change a selected fact, permission or catalogue as the case requires. */
export async function change(kind: string, memoryId: string = DeliveryExample.Fact,
  text: string = InitialExample.ReplacementText)
{
  if (kind === DeliveryExample.Removed) {
    await setup.append(InitialExample.Member, 'member.removed', { memberId: ActorId.Alice,
      removedBy: ActorId.Alice });
  } else if (kind === correction) {
    const keys = memoryKeys(options.keyDirectory!);
    const identity = { silo: 'test', scopeId, scopeKind: NativeTool.Person,
      ownerId: ActorId.Alice, memoryId, revision: 2 };
    keys.provision(identity);
    await setup.append(`scope-${scopeId}`, DeliveryExample.Corrected, { scopeId,
      scopeKind: NativeTool.Person, ownerId: ActorId.Alice,
      memoryId, revision: 2, schemaVersion: 1,
      expectedRevision: 1, supersedes: { memoryId, revision: 1 }, reason: MessageField.Human,
      kind: NativeTool.Preference, pinned: true, expiresAt: null, sources: [], dependsOn: [],
      ...keys.encrypt(identity, text) });
  } else {
    const identity = { schemaVersion: 1, scopeId, scopeKind: NativeTool.Person, ownerId: ActorId.Alice,
      memoryId, expectedRevision: 1, revision: 2 };
    await setup.append(`scope-${scopeId}`, DeliveryExample.Forgotten, identity);
  }
}

/** Use a fresh call id to select the private Recall request. */
export function recallRequest(callId: string)
{
  const metadata = { threadId: 'thread', callId,
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {} };
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
    name: NativeTool.Recall, arguments: { scopeId }, _meta: metadata } };
  const headers = { 'mcp-method': 'tools/call', 'mcp-name': NativeTool.Recall,
    'mcp-protocol-version': '2026-07-28' };
  return parseMemoryRequest(JSON.stringify(request), headers);
}

/** Change the selected key, fact, device or permission before delivery. */
export async function keyOrAccessChange(kind: string)
{
  if (kind === InitialExample.Directory) {
    keys.replaceDirectory();
  }
  if (kind === DeliveryExample.Unrelated) {
    await setup.append(InitialExample.Conversation, SharedEvent.TurnStarted,
      { assistantId: NativeTool.Assistant, conversationId: 'conversation',
        turnId: DeliveryExample.Unrelated });
  }
  if (kind === InitialExample.Missing || kind === InitialExample.Withdrawn) {
    keys.makeDirectoryPublic();
  }
  if (kind === InitialExample.Closed) {
    await setup.append('participation-conversation', 'conversation.closed',
      { conversationId: 'conversation', closedBy: ActorId.Alice });
  }
  if (kind === DeliveryExample.Replacement) {
    await setup.append('computer-assistant', 'computer.claimed',
      { assistantId: NativeTool.Assistant, computerId: DeliveryExample.Replacement, generation: 2,
        tokenId: 'token:next' });
  }
  if (kind === InitialExample.Expired) {
    const dateNow = vi.spyOn(Date, 'now');
    dateNow.mockReturnValue(Date.now() + InitialTiming.AdvanceToExpiryMs);
  }
  if (kind === correction || kind === removal || kind === DeliveryExample.Removed) {
    await change(kind);
  }
}
