/** @file Change saved facts, session state or permissions while a Computer is handling private input. */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { expect, vi } from 'vitest';
import type { Data } from 'ws';

import { memoryContextRecordedEventSchema } from '@opencrane/events/memory-context';
import { history } from '@opencrane/event-store/event-history';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import {
  invalidateMemoryAccess, invalidateMemoryContext,
} from '@opencrane/memory-recall/withdrawal';
import type { EventPayload } from '@opencrane/events-definitions/types';

import {
  ActorId, GrantResource, SharedEvent, MessageField, Execution, AccessRole,
  AssistantKind, SessionFrame,
} from '../../../../conversations/examples.ts';
import { DeliveryExample } from '../../../../memory/delivery/examples.ts';
import { ContextExample } from '../../../../memory/context/examples.ts';
import { NativeTool } from '../../../../memory/tools/native-examples.ts';
import { correction, removal } from '../../../../memory/withdrawal/examples.ts';
import { PollExample, PollTiming } from './examples.ts';
import {
  nats, computer, link, processor, sessions, frameSchema, readMessage, iam, scopeId,
  prepared, flush, append, startTurn, writeFact,
  observeFrames,
} from './installation.ts';

/** Replace or forget a fact using the original revision. */
export async function changed(kind: typeof correction | typeof removal = removal,
  memoryId: string = DeliveryExample.Fact)
{
  const data = { schemaVersion: 1, scopeId, scopeKind: NativeTool.Person, ownerId: ActorId.Alice,
    memoryId, revision: 2, expectedRevision: 1 };
  let changed: EventPayload = data;
  if (kind === correction) {
    const hash = createHash('sha256');
    hash.update(JSON.stringify(['test', scopeId, NativeTool.Person, ActorId.Alice, memoryId, 2]));
    changed = { ...data, kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [],
      dependsOn: [],
      keyId: `key:${hash.digest('hex')}`, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      supersedes: { memoryId, revision: 1 }, reason: MessageField.Human };
  }
  return append(`scope-${scopeId}`, `memory.${kind}`, changed);
}

/** Save the withdrawal event caused by editing a loaded fact. */
export async function invalidated(kind: typeof correction | typeof removal = removal)
{
  const cause = await changed(kind);
  const options = { silo: 'test', store: nats.store };
  const request = { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
    threadId: PollExample.Thread,
    inputGeneration: prepared.inputGeneration, causeId: cause.id };
  const invalidateMemoryContextCheck = expect(await invalidateMemoryContext(options, request));
  invalidateMemoryContextCheck.toMatchObject({ status: ContextExample.Invalidated });
  const rows = await history(nats.store, DeliveryExample.Conversation, 'test');
  return memoryContextRecordedEventSchema.parse(rows.at(-1)!.event);
}

/** Ask the assistant to recheck each active turn and deliver any pending stop. */
export async function poll()
{
  await Promise.all(processor.pollMemory(sessions));
  await flush();
}

/** Identify the exact Computer thread addressed by an interruption. */
export function targetInterrupt(call: string)
{
  return call === PollExample.Interrupt;
}

/** Add another private conversation on the same Computer. */
export async function otherTurn(requesterId: string = ActorId.Alice)
{
  if (requesterId === ActorId.Bob) {
    await append('member-bob', 'member.invited', { memberId: ActorId.Bob, invitationId: ActorId.Bob,
      email: 'b@example.test', role: AccessRole.Member, invitedBy: ActorId.Owner });
    await append('member-bob', 'member.joined', { memberId: ActorId.Bob, invitationId: ActorId.Bob,
      email: 'b@example.test', role: AccessRole.Member, displayName: 'Bob' });
  }

  await append('conversation-other', 'conversation.created', { conversationId: 'other',
    createdBy: requesterId, assistantId: NativeTool.Assistant, mode: PollExample.PersonalChat });
  const encrypted = ({ utterance: 'Independent question' });
  await append('conversation-other', 'message.posted', { conversationId: 'other',
    authorId: requesterId, authorKind: MessageField.Human, contentType: MessageField.Text,
      ...encrypted }, 'other-turn');
  await append('computer-assistant', 'computer.turn_started', { conversationId: 'other',
    turnId: 'other-turn', requesterId, assistantId: NativeTool.Assistant, computerId: 'computer',
    threadId: 'thread-2', task: 'chat_turn', executionMode: Execution.Restricted });
  // Seed an already running turn to test withdrawal isolation from older admitted work.
  await append('conversation-other', SharedEvent.TurnStarted, { conversationId: 'other',
    turnId: 'other-turn', assistantId: NativeTool.Assistant, threadId: 'thread-2' });
  await startTurn('other-turn', 'other', requesterId, 'thread-2');
  await link.settled();
  sessions.push({ conversationId: 'other', assistantId: NativeTool.Assistant, createdBy: requesterId,
    mode: PollExample.PersonalChat, createdAt: new Date().toISOString(),
      assistantKind: AssistantKind.Personal });
}

/** Keep a history request pending while the connection changes. */
export function holdHistory()
{
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const read = nats.store.readStream.bind(nats.store);
  let reads = 0;

  /** Pause only the selected conversation stream. */
  async function* held(...args: Parameters<typeof read>)
  {
    if (args[0] === DeliveryExample.Conversation) {
      reads++;
      entered.resolve();
      await release.promise;
    }
    yield* read(...args);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(held);

  /** Report how often polling requested the held stream. */
  function count()
  {
    return reads;
  }
  return { entered: entered.promise, release: release.resolve, count };
}

/** Start a fresh turn after the initial private session finishes. */
export async function startReplacement()
{
  const encrypted = ({ utterance: 'New request' });
  await append(DeliveryExample.Conversation, 'message.posted', { conversationId: ContextExample.ChatId,
    authorId: ActorId.Alice, authorKind: MessageField.Human, contentType: MessageField.Text,
      ...encrypted }, 'replacement');
  await append('computer-assistant', 'computer.turn_started', { conversationId: ContextExample.ChatId,
    turnId: 'replacement', requesterId: ActorId.Alice, assistantId: NativeTool.Assistant,
      computerId: 'computer',
    threadId: 'thread-2', task: 'chat_turn', executionMode: Execution.Restricted });
  // Resume older admitted work so its access does not depend on the withdrawn turn's memory.
  await append(DeliveryExample.Conversation, SharedEvent.TurnStarted,
    { conversationId: ContextExample.ChatId,
    turnId: 'replacement', assistantId: NativeTool.Assistant, threadId: 'thread-2' });
  // Recreate older isolated work without changing the withdrawn turn's thread.
  await startTurn('replacement', ContextExample.ChatId, ActorId.Alice, 'thread-2', false);
}

/** Complete the turn first and require proof that its private output was erased. */
export async function completionBeforePoll(replace: boolean, detect = false, expiresAt?: number,
  access?: () => Promise<void>)
{
  const send = link.socket.send.bind(link.socket);
  let stops = 0;

  /** Suppress acknowledgements so the Computer retains unconfirmed output. */
  function holdAcknowledgements(data: Data)
  {
    if (typeof data === 'string') {
      const decoded = readMessage(data);
      const frame = frameSchema.parse(decoded);
      if (frame.type === ContextExample.Acknowledged && !('token' in frame))
        return;
      if (frame.type === PollExample.Stop)
        stops++;
    }
    send(data);
  }
  const sendSpy = observeFrames(link.socket);
  sendSpy.mockImplementation(holdAcknowledgements);
  computer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId: PollExample.Thread, itemId: 'reply', delta: 'completed-private-canary' } });
  await flush();
  await link.settled();
  if (!access && expiresAt === undefined) {
    if (detect)
      await changed();
    else
      await invalidated();
  }
  computer.finish(PollExample.Thread);
  await flush();
  await link.settled();
  if (replace)
    await startReplacement();
  if (access)
    await access();
  if (expiresAt !== undefined) {
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValue(expiresAt);
  }
  const clearances: ReturnType<typeof readMessage>[] = [];

  /** Record exactly which private output the Computer says it erased. */
  function inspectClearance(raw: Buffer)
  {
    const decoded = readMessage(raw.toString());
    const frame = frameSchema.parse(decoded);
    if (frame.type === PollExample.Cleared)
      clearances.push(decoded);
  }
  link.socket.on('message', inspectClearance);
  await poll();
  let replayed = false;

  /** Look for an unintended replay of private text. */
  function inspect(raw: Buffer)
  {
    const message = raw.toString();
    if (message.includes('completed-private-canary'))
      replayed = true;
  }
  link.socket.on('message', inspect);
  send(JSON.stringify({ type: SessionFrame.Resume, since: 0 }));
  await flush();
  await link.settled();
  await poll();
  assert.equal(link.rejection, undefined);
  if (replace) {
    assert.equal(computer.grants.has('thread-2'), true);
    const callsCheck = expect(computer.calls);
    callsCheck.not.toContain('turn/interrupt:thread-2');
  }
  const responseCheck = expect({ stops, privateTextReplayedAfterInvalidation: replayed });
  responseCheck
    .toEqual({ stops: 1, privateTextReplayedAfterInvalidation: false });
  const clearancesCheck = expect(clearances);
  clearancesCheck.toEqual([{ type: PollExample.Cleared, conversationId: ContextExample.ChatId,
    turnId: ContextExample.TurnId, threadId: PollExample.Thread }]);
}

/** Add a fact or dependency that expires while the turn is running. */
export async function loadExpiringReference(transitive = false)
{
  const expiresAt = Date.now() + PollTiming.FactLifetimeMs;
  let reference = await writeFact('expiring', [], ActorId.Alice, new Date(expiresAt).toISOString());
  if (transitive) {
    reference = await writeFact('middle', [reference]);
    reference = await writeFact('leaf', [reference]);
  }
  await append(DeliveryExample.Conversation, ContextExample.Recorded, { ...prepared,
    action: ContextExample.Loaded, delivery: NativeTool.Recall, callDigest: 'a'.repeat(64),
    dispatchDigest: 'b'.repeat(64), byteCount: 10, additions: [reference],
    scopePositions: [{ scopeId, position: await nats.store.head(`scope-${scopeId}`) }] });
  return expiresAt;
}

/** Detect a change after the Computer has completed its answer. */
export async function completionBeforeDetection(replace: boolean)
{
  await completionBeforePoll(replace, true);
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const factsCheck = expect(facts);
  factsCheck.toMatchObject({ turnEnded: true,
    memoryContext: { status: ContextExample.Ended, executionAvailable: false } });
  assert.equal(facts.memoryContext?.events.size, 3);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
}
type AccessLoss = typeof AccessRole.Member | typeof DeliveryExample.Read | typeof GrantResource.ToolServer;

/** Remove a member or withdraw access to the selected resource. */
export async function loseAccess(kind: AccessLoss, granteeKind: string = AccessRole.Member,
  granteeId: string = ActorId.Alice)
{
  if (kind === AccessRole.Member) {
    await append(`member-${granteeId}`, 'member.removed',
      { memberId: granteeId, removedBy: ActorId.Owner });
    return;
  }
  const resourceId = kind === DeliveryExample.Read ? scopeId : DeliveryExample.Server;
  await append(grantStream(kind, resourceId), 'grant.revoked',
    { resourceType: kind, resourceId, granteeKind, granteeId, revokedBy: ActorId.Owner });
}

/** Ask for the current decision on withdrawing the loaded context. */
export function accessReceipt()
{
  const options = { silo: 'test', store: nats.store, binding: iam };
  const request = { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
    threadId: PollExample.Thread,
    inputGeneration: prepared.inputGeneration };
  return invalidateMemoryAccess(options, request);
}

/** Compare the withdrawal with events recorded for the requester. */
export async function accessEvidence(ended = false)
{
  const cold = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
  const calls = [...computer.calls];
  const facts = await readChatFacts(cold, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const callsCheck = expect(computer.calls);
  callsCheck.toEqual(calls);
  const state = facts.memoryContext!;
  assert.equal(state.status, ended ? ContextExample.Ended : ContextExample.Invalidated);
  assert.equal(state.executionAvailable, false);
  const withdrawals: ReturnType<typeof memoryContextRecordedEventSchema.parse>[] = [];
  for (const encoded of state.events.values()) {
    const event = memoryContextRecordedEventSchema.parse(JSON.parse(encoded));
    if (event.data.action === ContextExample.Invalidated)
      withdrawals.push(event);
  }
  assert.equal(withdrawals.length, 1);
  const dataCheck = expect(withdrawals[0]!.data);
  dataCheck.toMatchObject({ ...prepared,
    action: ContextExample.Invalidated, reason: PollExample.AccessChanged,
      scopePositions: state.scopePositions });
  const references = expect(state.references);
  references.toContainEqual({ scopeId, memoryId: DeliveryExample.Fact, revision: 1 });
}
