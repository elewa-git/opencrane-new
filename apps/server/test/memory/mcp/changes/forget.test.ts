/** @file Check that Forget honours the saved evidence and replays one receipt. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  call,
  capability,
  headers,
  keys,
  projection,
  route,
  scopeId,
  setup,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import { decodeJwt } from 'jose';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { history } from '@opencrane/event-store/event-history';
import { memoryCleanupRecordedEventSchema, type MemoryIdentity } from '@opencrane/events-memory-records';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { ActorId, WorkStatus } from '../../../conversations/examples.ts';
import { memoryFixtureDirectory } from '../../../support/memory/facts/memory-directory.ts';
import {
  changeReplySchema,
  eventTypeSchema,
  requestIdSchema,
} from '../../../support/memory/mcp/contracts.ts';
import type { EncryptedFact } from '../../../support/memory/mcp/fixture.types.ts';
import {
  correctionOptions,
  correctionStatus,
  invalidChange,
  invalidForgetClaims,
  responseStatus,
} from '../../../support/memory/mcp/publication.ts';
import {
  changePolicy,
  changeRequest,
  preparedChangeClaims,
  refusedChange,
  sendChange,
} from '../../../support/memory/mcp/requests/change.ts';
import { ContextExample } from '../../context/examples.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { MemoryExample, MemoryScope, MemoryTime, MemoryTool, ToolMode } from '../examples.ts';

async function recordCleanup(changeId: string,
  outcome: typeof DeliveryExample.Unavailable | typeof WorkStatus.Completed)
{
  const id = crypto.randomUUID();
  const data = { schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
    changeId, outcome,
    ...(outcome === DeliveryExample.Unavailable ? { failureCode: MemoryExample.CleanupExhausted } : {}) };
  const event = memoryCleanupRecordedEventSchema.parse({ id, commandId: id,
    silo: MemoryExample.Silo, subject: `scope-${scopeId}`, type: DeliveryExample.Cleaned,
    source: 'opencrane-worker', time: new Date().toISOString(),
    principal: { kind: ContextExample.Server, id: 'opencrane-worker' }, correlation: {}, data });
  await setup.nats.seed([event]);
  return event;
}

/** Verify a receipt read and a complete replay neither reveal the forgotten fact nor write data. */
async function checkForgetReplay(scope: Pick<MemoryIdentity, 'scopeId' | 'scopeKind' | 'ownerId'>,
  files: string[])
{
  const { readAgentChange } = await import('@opencrane/memory-changes/agent-change-receipt');
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  const writes = vi.spyOn(setup.nats.store, 'append');
  await readAgentChange(correctionOptions(), ActorId.Alice, scope, 'change');
  const decryptsCheck = expect(decrypts);
  decryptsCheck.not.toHaveBeenCalled();
  const writesCheck = expect(writes);
  writesCheck.not.toHaveBeenCalled();
  decrypts.mockRestore();
  writes.mockRestore();
  const readdirSyncCheck = expect(readdirSync(memoryFixtureDirectory(setup)));
  readdirSyncCheck.toEqual(files);
  const { detailFact } = await import('@opencrane/memory-history');
  function replayDecrypt(identity: MemoryIdentity, value: EncryptedFact)
  {
    const responseCheck = expect([MemoryExample.Target, MemoryExample.Pinned]);
    responseCheck.not.toContain(identity.memoryId);
    return keys.decrypt(identity, value);
  }
  const replayProjection = memoryProjection({ decrypt: replayDecrypt });
  const replayWrites = vi.spyOn(setup.nats.store, 'append');
  await setup.runner.rebuild(replayProjection);
  const replayWritesCheck = expect(replayWrites);
  replayWritesCheck.not.toHaveBeenCalled();
  replayWrites.mockRestore();
  const replayFilesCheck = expect(readdirSync(memoryFixtureDirectory(setup)));
  replayFilesCheck.toEqual(files);
  const detailFactCheck = expect(await detailFact(correctionOptions(), ActorId.Alice, scope,
    MemoryExample.Target));
  detailFactCheck.toMatchObject({
    status: DeliveryExample.Unavailable, reason: DeliveryExample.Erased });
}

/** Check when the fact becomes hidden and when cleanup can report a completion time. */
async function checkForgetCleanup(changeId: string)
{
  const { memoryChanges } = await import('@opencrane/memory-turn-privacy/watch-revisions');
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  const detect = memoryChanges(correctionOptions());
  await detect(chat.memoryContext!);
  const invalidated = await readChatFacts(setup.nats.store, MemoryExample.Silo,
    MemoryExample.Conversation, MemoryExample.Turn);
  const memoryContextCheck = expect(invalidated.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated, reason: ContextExample.Changed });
  await recordCleanup(changeId, DeliveryExample.Unavailable);
  const afterChangeReceipt = await correctionStatus();
  const afterChangeCheck = expect(messageObjectSchema.parse(afterChangeReceipt.json()));
  afterChangeCheck.toMatchObject({ hidden: true, cleanupStatus: DeliveryExample.Unavailable });
  const completed = await recordCleanup(changeId, WorkStatus.Completed);
  const afterCleanupReceipt = await correctionStatus();
  const afterCleanupCheck = expect(messageObjectSchema.parse(afterCleanupReceipt.json()));
  afterCleanupCheck.toMatchObject({ hidden: true,
    cleanupStatus: DeliveryExample.Erased, forgottenAt: completed.time });
}

async function savedAgentForget(lostReply: boolean)
{
  const request = await changeRequest(MemoryTool.Forget, false);
  const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const { remember } = await import('@opencrane/memory-changes/commands');
  await remember(correctionOptions(), ActorId.Alice, scope, { commandId: 'change', text: 'Human fact',
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [], dependsOn: [] });
  const initialReceipt = await correctionStatus();
  const initialCheck = expect(messageObjectSchema.parse(initialReceipt.json()));
  initialCheck.toEqual({ outcome: DeliveryExample.Unconfirmed });
  const before = await history(setup.nats.store, `scope-${scopeId}`, MemoryExample.Silo);
  const original = setup.nats.store.append.bind(setup.nats.store);
  async function append(command: Parameters<typeof original>[0])
  {
    const result = await original(command);
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Forgotten) {
      assert.equal(result.status, 'appended');
      if (lostReply) {
        throw new Error('Lost reply');
      }
    }
    return result;
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  // Hold time still so this case tests receipt recovery after a real accepted append.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  let response: Awaited<ReturnType<typeof setup.call>>;
  try {
    response = await setup.call(request.requestHeaders, request.body, route);
  } finally {
    vi.useRealTimers();
    appends.mockRestore();
  }
  assert.equal(response.status, 200, response.text);
  const received = changeReplySchema.parse(JSON.parse(response.text));
  assert.equal(received.result.structuredContent.outcome,
    lostReply ? DeliveryExample.Unconfirmed : DeliveryExample.Accepted);
  const rows = await history(setup.nats.store, `scope-${scopeId}`, MemoryExample.Silo);
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(before.length + 1);
  const saved = rows.at(-1)!;
  const eventCheck = expect(saved.event);
  eventCheck.toMatchObject({ type: DeliveryExample.Forgotten,
    principal: { kind: DeliveryExample.Agent, id: ActorId.Alice }, correlation: {
      conversation: MemoryExample.Conversation, turn: MemoryExample.Turn,
        request: requestIdSchema.parse(decodeJwt(capability)['requestId']) },
    data: { memoryId: MemoryExample.Target, revision: 2, expectedRevision: 1 } });
  const files = readdirSync(memoryFixtureDirectory(setup));
  const status = await correctionStatus();
  assert.equal(status.statusCode, 200, status.body);
  const statusCheck = expect(messageObjectSchema.parse(status.json()));
  statusCheck.toMatchObject({ operation: MemoryTool.Forget, outcome: DeliveryExample.Accepted,
    changeId: saved.event.id, hidden: true, cleanupStatus: DeliveryExample.Pending });
  const bodyCheck = expect(status.body);
  bodyCheck.not.toMatch(/canary|ciphertext|keyId|recallProof|forgottenAt/u);
  await setup.runner.run(projection);
  const humanReceipt = await correctionStatus('changes');
  const humanCheck = expect(messageObjectSchema.parse(humanReceipt.json()));
  humanCheck.toMatchObject({ outcome: DeliveryExample.Saved, revision: 1 });
  await checkForgetReplay(scope, files);
  const next = await setup.call(headers, call, route);
  assert.equal(next.status, 403);
  const retry = await setup.call(request.requestHeaders, request.body, route);
  assert.equal(retry.status, 403);
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), saved.sequence);
  await checkForgetCleanup(saved.event.id);
}

it.each([false, true])('saves one agent Forget and recovers without resending (lost=%s)',
  { meta: { correctionDependency: true } }, savedAgentForget);

async function forgetPolicy(value: typeof ToolMode.Ask | typeof ToolMode.Block)
{
  await changePolicy(value, MemoryTool.Forget);
}

it.each([ToolMode.Ask, ToolMode.Block] as const)('checks Forget policy independently of recall: %s',
  forgetPolicy);

async function invalidForget(change: typeof invalidForgetClaims[number])
{
  await invalidChange(change, MemoryTool.Forget);
}

it.each(invalidForgetClaims)('refuses an agent Forget with %s', invalidForget);

async function forgetWithoutKeys()
{
  const request = await changeRequest(MemoryTool.Forget, false);
  const rows = await history(setup.nats.store, `scope-${scopeId}`, MemoryExample.Silo);
  for (const row of rows) {
    const key = z.object({ memoryId: z.string(), keyId: z.string() });
    const data = key.parse(row.event.data);
    if (data.memoryId === MemoryExample.Target) {
      rmSync(`${memoryFixtureDirectory(setup)}/${data.keyId.slice(4)}`);
    }
  }
  const response = await setup.call(request.requestHeaders, request.body, route);
  assert.equal(response.status, 200, response.text);
  const latestReceipt = await correctionStatus();
  const receiptCheck = expect(messageObjectSchema.parse(latestReceipt.json()));
  receiptCheck.toMatchObject({ operation: MemoryTool.Forget, hidden: true,
    cleanupStatus: DeliveryExample.Pending });
}

it('accepts metadata-proved Forget without the target key', forgetWithoutKeys);

async function racedForget(other: typeof MemoryTool.Forget | typeof MemoryTool.Correct)
{
  const first = await changeRequest(MemoryTool.Forget, false);
  const second = structuredClone(first);
  if (other === MemoryTool.Correct) {
    second.body.params.name = MemoryTool.Correct;
    second.requestHeaders['mcp-name'] = MemoryTool.Correct;
    Object.assign(second.body.params.arguments, { text: 'Replacement private canary',
      kind: DeliveryExample.Fact, pinned: false, expiresAt: null,
      dependsOn: [{ scopeId, memoryId: MemoryExample.Pinned, revision: 1 }] });
  }
  const firstClaims = await preparedChangeClaims(first);
  const secondClaims = await preparedChangeClaims(second);
  const before = await history(setup.nats.store, `scope-${scopeId}`, MemoryExample.Silo);
  // Hold time still to test lock ordering. Separate cases check signed expiry.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  let results: Awaited<ReturnType<typeof sendChange>>[];
  try {
    const firstToken = await setup.tokens.memoryContext(firstClaims, Date.now() + MemoryTime.PassMs);
    const secondToken = await setup.tokens.memoryContext(secondClaims, Date.now() + MemoryTime.PassMs);
    results = await Promise.all([sendChange(first, firstToken), sendChange(second, secondToken)]);
  } finally {
    vi.useRealTimers();
  }
  const statuses = results.map(responseStatus);
  const statusesCheck = expect(statuses);
  statusesCheck.toContain(200);
  const after = await history(setup.nats.store, `scope-${scopeId}`, MemoryExample.Silo);
  const afterCheck = expect(after);
  afterCheck.toHaveLength(before.length + 1);
  const latestReceipt = await correctionStatus();
  const receiptCheck = expect(messageObjectSchema.parse(latestReceipt.json()));
  receiptCheck.toMatchObject({ outcome: DeliveryExample.Accepted, revision: 2,
    changeId: after.at(-1)!.event.id });
}

it.each([MemoryTool.Forget, MemoryTool.Correct] as const)('saves one change when Forget races %s',
  racedForget);

async function forgetWithoutLoadedEvidence()
{
  const request = await changeRequest(MemoryTool.Forget, false, 1, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  await refusedChange(request);
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

it('refuses Forget with a target proof but no loaded evidence', forgetWithoutLoadedEvidence);
