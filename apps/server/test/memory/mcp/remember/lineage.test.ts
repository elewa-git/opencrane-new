/** @file Check each new fact against every reference delivered during the turn. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  call,
  headers,
  keys,
  metadata,
  projection,
  route,
  scopeId,
  setup,
  teamFixture,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readdirSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { checkRecallProof } from '@opencrane/memory-recall/proof';
import { verifyMemoryContext } from '@opencrane/memory-tools/tool-context';
import { parseMemoryRequest } from '@opencrane/models/mcp';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { AccessCase, ActorId } from '../../../conversations/examples.ts';
import { memoryFixtureDirectory } from '../../../support/memory/facts/memory-directory.ts';
import { eventTypeSchema } from '../../../support/memory/mcp/contracts.ts';
import {
  backendRemember,
  contextRecord,
  grantWrite,
  loadedWrite,
  preparationTurn,
  recalledRemember,
  rememberHeaders,
  rememberedSchema,
  seedEvidence,
  signedRemember,
} from '../../../support/memory/mcp/requests/remember.ts';
import { ContextExample } from '../../context/examples.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import {
  MemoryEvent,
  MemoryExample,
  MemoryScope,
  MemoryStream,
  MemoryTime,
  MemoryTool,
} from '../examples.ts';

/** Supply more facts than the signed evidence includes. */
const extraReference = 'superset';
/** Change a loaded fact before it is used as a dependency. */
const correctedFact = 'corrected';
/** Omit the record which would prove that the turn received the facts. */
const absentRecord = 'absent';
/** Present a record with no facts. */
const emptyProof = 'empty';

async function grantChangedDuringLineage(restore: boolean)
{
  const body = await loadedWrite(`lineage-grant-change-${String(restore)}`);
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  const scopeSubject = `scope-${scopeId}`;
  const before = await setup.nats.store.head(scopeSubject);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const originalCipher = crypto.createCipheriv;
  let prepared = false;
  let changed = false;
  let finished = false;
  function createCipher(...argumentsValue: Parameters<typeof originalCipher>)
  {
    const cipher = originalCipher(...argumentsValue);
    prepared = true;
    return cipher;
  }
  async function* readStream(subject: string, from?: number, deadline?: number,
    includeConversationCloses?: boolean)
  {
    const lineageRead = prepared && !changed && subject === MemoryStream.Conversation;
    if (lineageRead) {
      assert.equal(from, chat.sequence + 1);
      assert.equal(includeConversationCloses, true);
      changed = true;
      const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
        granteeKind: MemoryExample.Assistant, granteeId: MemoryExample.Assistant, revokedBy: ActorId.Alice };
      const revoked = await setup.append(grantStream(DeliveryExample.Write, scopeId),
        MemoryEvent.GrantRevoked, fields);
      await setup.auth.handler.handle(revoked, setup.db);
      if (restore)
        await grantWrite(MemoryExample.Assistant);
    }
    yield* originalRead(subject, from, deadline, includeConversationCloses);
    if (lineageRead) {
      const nowCheck = expect(performance.now());
      nowCheck.toBeLessThan(deadline!);
      finished = true;
    }
  }
  const cipher = vi.spyOn(crypto, 'createCipheriv');
  cipher.mockImplementationOnce(createCipher);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  try {
    const response = await backendRemember(body);
    assert.equal(changed, true);
    assert.equal(finished, true);
    const statusCheck = expect.soft(response.statusCode, response.body);
    statusCheck.toBe(403);
    const positionCheck = expect.soft(await setup.nats.store.head(scopeSubject));
    positionCheck.toBe(before);
  } finally {
    reads.mockRestore();
    cipher.mockRestore();
  }
}

it.each([false, true])(
  'refuses a write grant changed during the final lineage read (restored=%s)',
  grantChangedDuringLineage);

async function rightsWithdrawnBeforeAppend(kind: string)
{
  const body = await loadedWrite(`append-rights-${kind}`);
  const scopeSubject = `scope-${scopeId}`;
  const before = await setup.nats.store.head(scopeSubject);
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  let changed = false;
  async function append(command: Parameters<typeof originalAppend>[0])
  {
    const eventType = eventTypeSchema.parse(command.event).type;
    if (eventType === MemoryExample.Written) {
      assert.equal(changed, false);
      changed = true;
      if (kind === DeliveryExample.Write) {
        const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
          granteeKind: MemoryExample.Assistant, granteeId: MemoryExample.Assistant,
            revokedBy: ActorId.Alice };
        const revoked = await setup.append(grantStream(DeliveryExample.Write, scopeId),
          MemoryEvent.GrantRevoked, fields);
        await setup.auth.handler.handle(revoked, setup.db);
      } else {
        const settings = { assistantId: MemoryExample.Assistant, changedBy: ActorId.Alice,
          changedFields: ['active'], active: false };
        await setup.append(MemoryStream.Assistant, 'assistant.settings_changed', settings);
      }
      // Wait for the saved change before allowing the real store to append the fact.
      const nowCheck = expect(performance.now());
      nowCheck.toBeLessThan(command.deadline!);
    }
    return originalAppend(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  try {
    const response = await backendRemember(body);
    assert.equal(changed, true);
    const statusCheck = expect.soft(response.statusCode, response.body);
    statusCheck.toBe(403);
    const positionCheck = expect.soft(await setup.nats.store.head(scopeSubject));
    positionCheck.toBe(before);
  } finally {
    appends.mockRestore();
  }
}

it.each([DeliveryExample.Write, MemoryExample.AssistantAccess])(
  'refuses %s withdrawn immediately before the real store append', rightsWithdrawnBeforeAppend);

async function refusesWithoutFact(body: Awaited<ReturnType<typeof recalledRemember>>)
{
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await backendRemember(body);
  assert.equal(response.statusCode, 403, response.body);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

async function completeLoadedWrite()
{
  const body = await loadedWrite();
  const secondMetadata = { ...metadata, callId: 'second-recall' };
  const argumentsValue = { scopeId, query: MemoryExample.Query };
  const secondCall = { ...call, params: { ...call.params,
    arguments: argumentsValue, _meta: secondMetadata } };
  assert.equal((await setup.call(headers, secondCall, route)).status, 200);
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  body.params.arguments.dependsOn = [...chat.memoryContext!.references];
  body.params.arguments.dependsOn.reverse();
  const first = await backendRemember(body);
  assert.equal(first.statusCode, 200, first.body);
  const saved = rememberedSchema.parse(first.json()).result.structuredContent;
  const retry = await backendRemember(body);
  const retryCheck = expect(messageObjectSchema.parse(retry.json()));
  retryCheck.toEqual(messageObjectSchema.parse(first.json()));
  const rows: StoredEvent[] = [];
  for await (const row of setup.nats.store.readStream(`scope-${scopeId}`)) {
    if (row.event.id === saved.memoryId)
      rows.push(row);
  }
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(1);
  const dataCheck = expect(rows[0]?.event.data);
  dataCheck.toMatchObject({ dependsOn: body.params.arguments.dependsOn });
  const directory = memoryFixtureDirectory(setup);
  const filesBefore = readdirSync(directory);
  const cold = { readStream: setup.nats.store.readStream.bind(setup.nats.store),
    clock: setup.nats.store.clock };
  const responseCheck = expect((await readChatFacts(cold, MemoryExample.Silo,
    MemoryExample.Conversation, MemoryExample.Turn)).memoryContext);
  responseCheck
    .toEqual(chat.memoryContext);
  await setup.runner.rebuild(projection);
  const rebuilt = await setup.db.query(`SELECT scope_id AS "scopeId",
    dependency_id AS "memoryId", dependency_revision::integer AS revision
    FROM memory_dependencies WHERE memory_id=$1`, [saved.memoryId]);
  const additionalRowsCheck = expect(rebuilt.rows);
  additionalRowsCheck.toHaveLength(body.params.arguments.dependsOn.length);
  const rebuiltRowsCheck = expect(rebuilt.rows);
  rebuiltRowsCheck.toEqual(expect.arrayContaining(body.params.arguments.dependsOn));
  const readdirSyncCheck = expect(readdirSync(directory));
  readdirSyncCheck.toEqual(filesBefore);
  body.params.arguments.dependsOn.reverse();
  await refusesWithoutFact(body);
  body.params.arguments.dependsOn.pop();
  await refusesWithoutFact(body);
}

it('saves complete lineage across recalls in any order and returns a lost receipt once',
  completeLoadedWrite);

async function firstProofGeneration()
{
  const body = await loadedWrite();
  const data = await contextRecord();
  const token = await signedRemember(body);
  const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const claim = { inputGeneration: data.inputGeneration };
  checkRecallProof(testAuthConfig().cookieSecret, context, body.params.arguments.recallProof,
    body.params.arguments.dependsOn, claim);
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  body.params.arguments.recallProof = recallProof(testAuthConfig().cookieSecret, context,
    body.params.arguments.dependsOn, 'another-input');
  await refusesWithoutFact(body);
}

it('binds the first proof to its prepared input generation', firstProofGeneration);

async function changedLoadedContext(change: string)
{
  const body = await loadedWrite();
  const prepared = await contextRecord();
  if (change === extraReference) {
    body.params.arguments.dependsOn.push({ scopeId, memoryId: 'fact_20', revision: 1 });
  } else {
    let data: typeof prepared = { ...prepared, action: ContextExample.Invalidated,
      reason: ContextExample.Changed };
    if (change === ContextExample.Ended)
      data = { ...data, action: ContextExample.Ended, reason: ContextExample.Ended };
    if (change === MemoryScope.Group || change === MemoryScope.Notes) {
      const otherScope = memoryScopeId(MemoryExample.Silo, change, AccessCase.Sales);
      const additions = [{ scopeId: otherScope, memoryId: 'shared-fact', revision: 1 }];
      Object.assign(data, { action: ContextExample.Loaded, reason: MemoryExample.None,
        delivery: MemoryTool.Recall,
        callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), additions,
        scopePositions: [{ scopeId: otherScope, position: 0 }], byteCount: 1 });
    }
    await seedEvidence(data);
  }
  await refusesWithoutFact(body);
}

async function changedPersonalContext(change: string)
{
  await changedLoadedContext(change);
}

it.each([extraReference, ContextExample.Invalidated, ContextExample.Ended, MemoryScope.Group,
  MemoryScope.Notes])(
  'refuses complete person lineage when the loaded context has %s', changedPersonalContext);

it.each([MemoryScope.Group, MemoryScope.Notes])(
  'refuses a team assistant write after loaded %s references', teamFixture, changedLoadedContext);

async function racesLoadedContext(change: string)
{
  const body = await loadedWrite();
  const prepared = await contextRecord();
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  let changed = false;
  let sawIncrement = false;
  async function* read(subject: string, from?: number, deadline?: number,
    includeCloses?: boolean)
  {
    if (subject === `scope-${scopeId}` && !changed) {
      changed = true;
      if (change === MemoryExample.Closed) {
        await setup.append('participation-conversation', MemoryExample.ConversationClosed,
          { conversationId: MemoryExample.Conversation, closedBy: ActorId.Alice });
      } else {
        const data = { ...prepared, action: ContextExample.Invalidated, reason: ContextExample.Changed };
        if (change === ContextExample.Loaded) {
          Object.assign(data, { action: ContextExample.Loaded, reason: MemoryExample.None,
            delivery: MemoryTool.Recall,
            callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64), byteCount: 1,
            additions: [{ scopeId, memoryId: MemoryExample.Pinned, revision: 1 }] });
        }
        await seedEvidence(data);
      }
    }
    if (changed && subject === MemoryStream.Conversation) {
      const fromCheck = expect(from);
      fromCheck.toBeGreaterThan(chat.sequence);
      sawIncrement = true;
    }
    yield* original(subject, from, deadline, includeCloses);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(read);
  try {
    await refusesWithoutFact(body);
    assert.equal(changed, true);
    assert.equal(sawIncrement, true);
  } finally {
    reads.mockRestore();
  }
}

it.each([ContextExample.Loaded, ContextExample.Invalidated, MemoryExample.Closed])(
  'refuses %s after reading evidence using only new conversation rows', racesLoadedContext);

async function obsoleteLoadedFact(change: string)
{
  const expires = Date.now() + MemoryTime.LifetimeMs;
  const identity = { silo: MemoryExample.Silo, scopeId, scopeKind: MemoryScope.Person,
    ownerId: ActorId.Alice, memoryId: 'expiring-loaded', revision: 1 };
  keys.provision(identity);
  await setup.append(`scope-${scopeId}`, MemoryExample.Written, {
    schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
    memoryId: identity.memoryId, revision: 1, kind: DeliveryExample.Fact, pinned: false,
    expiresAt: new Date(expires).toISOString(), sources: [], dependsOn: [],
    ...keys.encrypt(identity, 'Deliver exactly') });
  await setup.runner.run(projection);
  const body = await loadedWrite();
  const dependsOnCheck = expect(body.params.arguments.dependsOn);
  dependsOnCheck.toContainEqual({ scopeId,
    memoryId: identity.memoryId, revision: 1 });
  if (change === correctedFact) {
    await setup.append(`scope-${scopeId}`, DeliveryExample.Corrected, { scopeId,
      memoryId: identity.memoryId, ciphertext: 'ZmFrZS1jaXBoZXJ0ZXh0', keyId: 'key:2' });
  }
  if (change === DeliveryExample.Erased) {
    await setup.append(`scope-${scopeId}`, DeliveryExample.Forgotten, { scopeId,
      memoryId: identity.memoryId });
  }
  const now = Date.now.bind(Date);
  const clock = vi.spyOn(Date, 'now');
  if (change === MemoryExample.Expired) {
    clock.mockReturnValue(expires);
  } else {
    clock.mockImplementation(now);
  }
  try {
    await refusesWithoutFact(body);
  } finally {
    clock.mockRestore();
  }
}

it.each([MemoryExample.Expired, correctedFact, DeliveryExample.Erased])(
  'refuses a loaded fact that is %s before any fact append', obsoleteLoadedFact);

async function missingLoadedEvidence(stage: string)
{
  const body = await recalledRemember('missing-evidence');
  const selected = await preparationTurn(body);
  if (stage !== absentRecord) {
    const original = await contextRecord();
    const data = { ...original, turnId: 'preparation-turn', threadId: 'preparation-thread',
      inputGeneration: 'preparation-input' };
    await seedEvidence(data);
    if (stage === emptyProof) {
      const loaded = { ...data, action: ContextExample.Loaded, delivery: MemoryTool.Recall,
        callDigest: '1'.repeat(64), dispatchDigest: '2'.repeat(64), byteCount: 1 };
      await seedEvidence(loaded);
    }
  }
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await backendRemember(selected.body, selected.overrides);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

it.each([absentRecord, ContextExample.Prepared, emptyProof])(
  'refuses valid personal proofs with %s loaded evidence', missingLoadedEvidence);
