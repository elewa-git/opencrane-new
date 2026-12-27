/** @file Start a private conversation with one loaded fact and a connected Computer. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { z } from 'zod';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { Data } from 'ws';

import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { parseEventByType } from '@opencrane/events/parse';
import { natsFixture } from '@opencrane/event-store/testing';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { history } from '@opencrane/event-store/event-history';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { memoryKeys, memoryScopeId } from '@opencrane/projections/memory-keys';
import { memoryProjection } from '@opencrane/projections/memory';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { database } from '@opencrane/projections/testing';
import { catalogueEvidence, toolEvidence } from '@opencrane/models/testing';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { createLogger } from '@opencrane/observability';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { messageObjectSchema } from '@opencrane/protocol-json';
import type { EventPayload } from '@opencrane/events-definitions/types';

import { holdFixtureClock } from '../../../../../../ops/test/support/routine-clock.ts';
import { personalMemoryKeysFixture } from '../personal-memory-keys.ts';
import {
  initialQualificationFixture,
} from '../initial-qualification.ts';
import { fixture } from '../../../../../../computer/test/bridge/bridge-gate-fixture.ts';
import { assistantProcessor } from '../../../../../src/chat/turns/bridge-poll.ts';
import { connectBridge } from '../../../../../src/chat/bridge.ts';
import {
  ActorId, GrantResource, MessageField, Execution, AccessRole, AssistantKind, WorkStatus,
} from '../../../../conversations/examples.ts';
import { DeliveryExample } from '../../../../memory/delivery/examples.ts';
import { ContextExample } from '../../../../memory/context/examples.ts';
import { NativeTool } from '../../../../memory/tools/native-examples.ts';
import { PollExample, PollTiming } from './examples.ts';

let keyDirectory: string;
let storage: Awaited<ReturnType<typeof database>>;

/** Observe Memory readiness while a Computer is preparing input. */
export let deployment: Awaited<ReturnType<typeof initialQualificationFixture>>;

/** Read and append events for this conversation. */
export let nats: Awaited<ReturnType<typeof natsFixture>>;

/** Control the test Computer and inspect the grants it received. */
export let computer: Awaited<ReturnType<typeof fixture>>;

/** Exchange reports and acknowledgements over the live bridge. */
export let link: Awaited<ReturnType<typeof connectBridge>>;

/** Check whether a private turn may continue. */
export let processor: ReturnType<typeof assistantProcessor>;

/** Limit polling to this assistant’s active conversations. */
export const sessions: AgentSession[] = [];
const credentialText = z.string();

/** Read only the message type and the presence of a turn credential. */
export const frameSchema = z.object({ type: z.string(), token: credentialText.optional() });
type BridgeMessage = z.infer<typeof messageObjectSchema>;

/** Retain every reported field so unexpected tokens or initial text fail the test. */
export function readMessage(text: string): BridgeMessage
{
  return messageObjectSchema.parse(JSON.parse(text));
}

/** Catch any attempt to start a new Computer merely to stop an old turn. */
function forbiddenConnection(): Promise<never>
{
  throw new Error('Must not open a computer');
}

/** Observe attempts to open a new Computer connection while polling. */
export const opening = vi.fn(forbiddenConnection);

/** Use test permissions without contacting a live store. */
export const iam = { silo: 'test', apiUrl: 'http://127.0.0.1:1',
  storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV', authorizationModelId: '01ARZ3NDEKTSV4RRFFQ69G5FAW' };

/** Identify Alice’s private facts. */
export const scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Alice);
const binding = { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
  requesterId: ActorId.Alice,
  assistantId: NativeTool.Assistant, computerId: 'computer', generation: 1,
  threadId: PollExample.Thread, inputGeneration: '1' };

/** Describe the initial context that the Computer loaded. */
export let prepared = { ...binding, projectionGeneration: 'projection', action: ContextExample.Prepared,
  delivery: null, callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
  byteCount: 0, hasOmissions: false, reason: NativeTool.NoAccount };

/** Identify the requester for the private conversation. */
function memberId()
{
  return Promise.resolve(ActorId.Alice);
}

/** Project saved facts and publish the permitted Recall tool. */
async function prepareInitialDelivery()
{
  storage = await database('pg');
  const memory = memoryKeys(keyDirectory);
  const logger = createLogger('memory-delivery', { level: 'silent' });
  const runner = new ProjectionRunner(storage.db, nats.store, logger);
  const projection = memoryProjection({ decrypt: memory.decrypt });
  await runner.initialise(projection);
  await runner.run(projection);
  const tool = toolEvidence({ name: NativeTool.Recall, reviewed: true, costCents: 0 });
  const catalogue = catalogueEvidence([tool]);
  await append(DeliveryExample.Catalogue, 'mcp.server_registered', { serverId: DeliveryExample.Server,
    kind: PollExample.Hosted,
    registeredBy: ActorId.Alice, locator: `registry.example.test/memory@sha256:${'a'.repeat(64)}` });
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + PollTiming.CatalogueLifetimeMs).toISOString();
  await append(DeliveryExample.Catalogue, 'mcp.server_discovered', { serverId: DeliveryExample.Server,
    connectionId: 'server', accountMode: NativeTool.NoAccount, checkedAt, expiresAt, ...catalogue });
  const policy = await readToolPolicy(nats.store, 'test', DeliveryExample.Server);
  const choice = { name: tool.name, revision: tool.revision,
    reviewDigest: toolReviewDigest(tool), mode: NativeTool.Allow };
  await append(DeliveryExample.Catalogue, PollExample.Reviewed, { serverId: DeliveryExample.Server,
    catalogueDigest: catalogue.schemaDigest, connectionId: 'server', accountMode: NativeTool.NoAccount,
    policyRevision: policy.policyRevision, reviewedBy: ActorId.Alice, tools: [choice] });
  await append(DeliveryExample.Catalogue, 'mcp.server_published', { serverId: DeliveryExample.Server,
    publishedBy: ActorId.Alice });
  deployment = await initialQualificationFixture();
  assert.equal(deployment.result.result, 'PASS');
  return { db: storage.db, keyDirectory, feed: { memberId } };
}

type FrameSender = { send(data: Data): void };

/** Observe complete WebSocket messages travelling in either direction on the bridge. */
export function observeFrames(socket: FrameSender)
{
  return vi.spyOn(socket, 'send');
}

/** Wait for the Computer to process messages already sent over the socket. */
export async function flush()
{
  /** Register the reply listener before pinging and propagate any socket error. */
  async function waitForReply()
  {
    await once(link.socket, 'pong');
  }
  const pong = waitForReply();
  link.socket.ping();
  await pong;
}

/** Save one valid event at the current position of its stream. */
export async function append(subject: string, type: string, data: EventPayload, id: string = randomUUID())
{
  const principal = type === PollExample.Reviewed
    ? { kind: MessageField.Human, id: ActorId.Alice }
    : { kind: MessageField.System, id: 'server' };
  const event = { id, commandId: id, silo: 'test', subject, type, data,
    source: 'opencrane-server', time: new Date().toISOString(), correlation: {},
    principal };
  assert.equal(parseEventByType(event).success, true);
  const expectedSequence = await nats.store.head(subject);
  // Use each fixture id once, without rereading growing streams while seeding history.
  const command = { event, expectedSequence, historyChecked: true as const };
  const appendCheck = expect(await nats.store.append(command));
  appendCheck.toMatchObject({ status: WorkStatus.Appended });
  return event;
}

/** Ask the Computer to start a thread and wait for the native request. */
export async function startTurn(id: string = ContextExample.TurnId,
  conversationId: string = ContextExample.ChatId, requesterId: string = ActorId.Alice,
  threadId: string = PollExample.Thread, personal = true)
{
  const frame = { type: ContextExample.TurnId, id, conversationId, requesterId,
    assistantId: NativeTool.Assistant,
    assistantKind: personal ? AssistantKind.Personal : undefined,
    executionMode: Execution.Restricted, text: 'Hello', token: 'fixture',
      expiresAt: Date.now() + PollTiming.TurnLifetimeMs };
  link.socket.send(JSON.stringify(frame));

  /** Verify the start reached the intended thread. */
  function running()
  {
    const callsCheck = expect(computer.calls);
    callsCheck.toContain(`turn/start:${threadId}`);
  }
  await vi.waitFor(running, { timeout: PollTiming.ReplyTimeoutMs });
  await flush();
}

/** Save an encrypted fact, including its lifetime and dependencies. */
export async function writeFact(memoryId: string, dependsOn: { scopeId: string;
  memoryId: string; revision: number }[] = [], ownerId: string = ActorId.Alice,
    expiresAt: string | null = null, pinned = false)
{
  const personalScope = memoryScopeId('test', NativeTool.Person, ownerId);
  const memory = memoryKeys(keyDirectory);
  const identity = { silo: 'test', scopeId: personalScope, scopeKind: NativeTool.Person,
    ownerId, memoryId, revision: 1 };
  memory.provision(identity);
  await append(`scope-${personalScope}`, 'memory.written', { schemaVersion: 1,
    scopeId: personalScope, scopeKind: NativeTool.Person, ownerId, memoryId, revision: 1,
    kind: DeliveryExample.Fact, pinned, expiresAt, sources: [], dependsOn,
    ...memory.encrypt(identity, 'Fixture memory fact') });
  return { scopeId: personalScope, memoryId, revision: 1 };
}

/** Create a personal assistant, assigned Computer and active conversation from events. */
async function seedTurn()
{
  await append('member-alice', 'member.invited', { memberId: ActorId.Alice, invitationId: 'invite',
    email: 'a@example.test', role: AccessRole.Member, invitedBy: ActorId.Owner });
  await append('member-alice', 'member.joined', { memberId: ActorId.Alice, invitationId: 'invite',
    email: 'a@example.test', role: AccessRole.Member, displayName: 'Alice' });
  await append('assistant-assistant', 'assistant.created', { assistantId: NativeTool.Assistant,
    ownerId: ActorId.Alice, kind: AssistantKind.Personal });
  await append('computer-assistant', 'computer.claimed', { assistantId: NativeTool.Assistant,
    computerId: 'computer', sandboxUid: 'sandbox', generation: 1, tokenId: 'token:test' });
  await append('computer-assistant', 'computer.ready', { assistantId: NativeTool.Assistant,
    computerId: 'computer', generation: 1, podUid: 'pod' });
  await append(DeliveryExample.Conversation, 'conversation.created', { conversationId: ContextExample.ChatId,
    createdBy: ActorId.Alice, assistantId: NativeTool.Assistant, mode: PollExample.PersonalChat });
  await append(DeliveryExample.Conversation, 'message.posted', { conversationId: ContextExample.ChatId,
    authorId: ActorId.Alice, authorKind: MessageField.Human, contentType: MessageField.Text,
      utterance: 'Hello' }, ContextExample.TurnId);
  await append('computer-assistant', 'computer.turn_started', { conversationId: ContextExample.ChatId,
    turnId: ContextExample.TurnId, requesterId: ActorId.Alice, assistantId: NativeTool.Assistant,
      computerId: 'computer',
    threadId: PollExample.Thread, task: 'chat_turn', executionMode: Execution.Restricted });
}

/** Start a bridge with an active turn that has already loaded one private fact. */
async function setup()
{
  nats = await natsFixture();
  const privateKeys = personalMemoryKeysFixture();
  keyDirectory = privateKeys.directory;
  computer = await fixture(false);
  await seedTurn();
  computer.socket.terminate();
  await once(computer.socket, 'close');

  /** Report that the permission store has caught up with the saved grants. */
  function applied()
  {
    return Promise.resolve(true);
  }

  /** Permit the initial request before testing changes to the member’s rights. */
  function allowed()
  {
    return Promise.resolve({ allowed: true, status: PollExample.Current });
  }
  const access = memberAuthorisation(iam);
  const appliedSpy = vi.spyOn(access, 'applied');
  appliedSpy.mockImplementation(applied);
  const checkAppliedSpy = vi.spyOn(access, 'checkApplied');
  checkAppliedSpy.mockImplementation(allowed);
  const checkSpy = vi.spyOn(access, 'check');
  checkSpy.mockImplementation(allowed);
  const actsForSpy = vi.spyOn(access, 'actsFor');
  actsForSpy.mockImplementation(allowed);
  const conversationSpy = vi.spyOn(access, 'conversation');
  conversationSpy.mockImplementation(allowed);
  const useSpy = vi.spyOn(access, 'use');
  useSpy.mockImplementation(allowed);
  const grants = [[GrantResource.ToolServer, DeliveryExample.Server], [DeliveryExample.Read,
    scopeId]] as const;
  const recipients = [[AccessRole.Member, ActorId.Alice], [NativeTool.Assistant,
    NativeTool.Assistant]] as const;
  for (const [resourceType, resourceId] of grants) {
    for (const [granteeKind, granteeId] of recipients) {
      await append(grantStream(resourceType, resourceId), 'grant.given',
        { resourceType, resourceId, granteeKind, granteeId, grantedBy: ActorId.Alice });
    }
  }
  await writeFact('root');
  await writeFact('base', [{ scopeId, memoryId: 'root', revision: 1 }]);
  await writeFact(DeliveryExample.Fact, [{ scopeId, memoryId: 'base', revision: 1 }], ActorId.Alice,
    null, true);
  const initial = await prepareInitialDelivery();
  const options = { silo: 'test', store: nats.store, binding: iam, ...initial };
  const input = { url: computer.socket.url, computerId: 'computer',
    assistantId: NativeTool.Assistant, bearer: 'test' };
  link = await connectBridge(options, input, computer.issuer);
  // Keep preparation time out of the access-change scenarios below.
  const setupClock = holdFixtureClock();
  await startTurn();
  await link.settled();
  setupClock.mockRestore();
  assert.equal(link.rejection, undefined);
  sessions.length = 0;
  sessions.push({ conversationId: ContextExample.ChatId, assistantId: NativeTool.Assistant,
    createdBy: ActorId.Alice,
    mode: PollExample.PersonalChat, createdAt: new Date().toISOString(),
      assistantKind: AssistantKind.Personal });

  /** Keep the session tied to the original connection. */
  function connectionId()
  {
    return 1;
  }

  /** Reuse the link to the running Computer. */
  function connected()
  {
    return link;
  }
  const connections = { refused: new Set<string>(), connection: opening, connectionId, connected };
  const loggerOptions = { level: 'silent' } as const;
  const deliveryLogger = createLogger('memory-delivery', loggerOptions);
  processor = assistantProcessor(options, computer.issuer, connections, deliveryLogger);
  opening.mockClear();
  const rows = await history(nats.store, DeliveryExample.Conversation, 'test');

  /** Locate the preparation that produced the first loaded fact. */
  function isPreparation(row: typeof rows[number])
  {
    if (row.event.type !== ContextExample.Recorded)
      return false;
    return memoryContextRecordedEventSchema.parse(row.event).data.action === ContextExample.Prepared;
  }
  const preparation = rows.find(isPreparation);
  assert.ok(preparation);
  const saved = memoryContextRecordedEventSchema.parse(preparation.event);
  prepared = { ...prepared, inputGeneration: saved.data.inputGeneration,
    projectionGeneration: saved.data.projectionGeneration };
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(facts.memoryContext?.initialLoaded, true);
  const referencesCheck = expect(facts.memoryContext?.references);
  referencesCheck.toEqual([{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }]);
}

/** Release the socket, temporary stores and test clocks after each turn. */
async function cleanup()
{
  vi.useRealTimers();
  vi.restoreAllMocks();
  link?.socket.terminate();
  await link?.settled();
  await computer?.close();
  await nats?.close();
  await storage?.close();
}

/** Give each selected test a fresh turn with private input. */
export function useDelivery()
{
  beforeEach(setup);
  afterEach(cleanup);
}
