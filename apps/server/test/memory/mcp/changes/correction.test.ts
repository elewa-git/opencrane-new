/** @file Check correction races, revocation and recovery after a lost reply. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  call,
  capability,
  headers,
  projection,
  route,
  scopeId,
  setup,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readdirSync } from 'node:fs';
import { decodeJwt } from 'jose';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { history } from '@opencrane/event-store/event-history';
import * as commandHistory from '@opencrane/memory-command-recovery/command-history';
import * as correctionCommands from '@opencrane/memory-changes/correct';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { ActorId } from '../../../conversations/examples.ts';
import { memoryFixtureDirectory } from '../../../support/memory/facts/memory-directory.ts';
import {
  changeReplySchema,
  eventTypeSchema,
  requestIdSchema,
} from '../../../support/memory/mcp/contracts.ts';
import {
  correctionOptions,
  correctionStatus,
  invalidChange,
  invalidCorrections,
  responseStatus,
} from '../../../support/memory/mcp/publication.ts';
import {
  changeRequest,
  changeToken,
  preparedChangeClaims,
  sendChange,
} from '../../../support/memory/mcp/requests/change.ts';
import { memoryClock } from '../../../support/memory/timing/memory-clock.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import {
  MemoryEvent,
  MemoryExample,
  MemoryScope,
  MemoryStream,
  MemoryTime,
  MemoryTool,
} from '../examples.ts';

/** Read the original receipt after the member has made another correction. */
const supersededRevision = 'superseded';
/** Read the original receipt after the member has removed the fact. */
const erasedRevision = 'erased';

/** Read the original receipt after another edit and after erasure without decrypting the fact. */
async function checkSupersededReceipt()
{
  const { correct } = await import('@opencrane/memory-changes/correct');
  await correct(correctionOptions(), ActorId.Alice, { scopeId, memoryId: MemoryExample.Target }, {
    commandId: 'human-correction', expectedRevision: 2, text: 'Later replacement',
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null });
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  decrypts.mockClear();
  const afterChangeReceipt = await correctionStatus();
  const afterChangeCheck = expect(messageObjectSchema.parse(afterChangeReceipt.json()));
  afterChangeCheck.toMatchObject({ revision: 2,
    contentStatus: supersededRevision });
  const keysBefore = readdirSync(memoryFixtureDirectory(setup));
  await setup.append(`scope-${scopeId}`, DeliveryExample.Forgotten, { scopeId,
    memoryId: MemoryExample.Target });
  const erased = await correctionStatus();
  const erasedCheck = expect(messageObjectSchema.parse(erased.json()));
  erasedCheck.toMatchObject({ outcome: DeliveryExample.Accepted, revision: 2,
    contentStatus: erasedRevision });
  // Allow one session-cookie decryption per HTTP status read.
  const decryptionCount = decrypts.mock.calls.length;
  decrypts.mockRestore();
  assert.equal(decryptionCount, 2);
  const readdirSyncCheck = expect(readdirSync(memoryFixtureDirectory(setup)));
  readdirSyncCheck.toEqual(keysBefore);
}

async function savedAgentCorrection(lostReply: boolean)
{
  memoryClock();
  const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const { remember } = await import('@opencrane/memory-changes/commands');
  await remember(correctionOptions(), ActorId.Alice, scope, { commandId: 'change', text: 'Human fact',
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [], dependsOn: [] });
  const initialReceipt = await correctionStatus();
  const initialCheck = expect(messageObjectSchema.parse(initialReceipt.json()));
  initialCheck.toEqual({ outcome: DeliveryExample.Unconfirmed });
  const request = await changeRequest(MemoryTool.Correct, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  async function append(command: Parameters<typeof original>[0])
  {
    const result = await original(command);
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Corrected && lostReply) {
      throw new Error('Lost reply');
    }
    return result;
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  const response = await setup.call(request.requestHeaders, request.body, route);
  assert.equal(response.status, 200, response.text);
  const received = changeReplySchema.parse(JSON.parse(response.text));
  assert.equal(received.result.structuredContent.outcome,
    lostReply ? DeliveryExample.Unconfirmed : DeliveryExample.Accepted);
  appends.mockRestore();
  const rows = await history(setup.nats.store, `scope-${scopeId}`, MemoryExample.Silo);
  const saved = rows.at(-1)!;
  const sequenceCheck = expect(saved.sequence);
  sequenceCheck.toBeGreaterThan(before);
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(25);
  const requestId = requestIdSchema.parse(decodeJwt(capability)['requestId']);
  const eventCheck = expect(saved.event);
  eventCheck.toMatchObject({ type: DeliveryExample.Corrected,
    principal: { kind: DeliveryExample.Agent, id: ActorId.Alice }, correlation: {
      conversation: MemoryExample.Conversation, turn: MemoryExample.Turn, request: requestId },
    data: { memoryId: MemoryExample.Target, revision: 2, expectedRevision: 1,
      dependsOn: [{ scopeId, memoryId: MemoryExample.Pinned, revision: 1 }],
      sources: [{ memberId: ActorId.Alice, commandId: 'original-statement' }] } });
  const status = await correctionStatus();
  assert.equal(status.statusCode, 200, status.body);
  const statusCheck = expect(messageObjectSchema.parse(status.json()));
  statusCheck.toMatchObject({ outcome: DeliveryExample.Accepted, changeId: saved.event.id,
    memoryId: MemoryExample.Target, revision: 2, contentStatus: DeliveryExample.Current });
  await setup.runner.run(projection);
  const humanReceipt = await correctionStatus('changes');
  const humanCheck = expect(messageObjectSchema.parse(humanReceipt.json()));
  humanCheck.toMatchObject({ outcome: DeliveryExample.Saved, revision: 1 });
  const bodyCheck = expect(status.body);
  bodyCheck.not.toMatch(/canary|ciphertext|keyId|recallProof/u);
  const { detailFact } = await import('@opencrane/memory-history');
  const detail = await detailFact(correctionOptions(), ActorId.Alice, scope, MemoryExample.Target);
  const detailCheck = expect(detail);
  detailCheck.toMatchObject({ fact: { revision: 2, text: 'Replacement private canary' } });
  await setup.runner.rebuild(projection);
  const detailFactCheck = expect(await detailFact(correctionOptions(), ActorId.Alice, scope,
    MemoryExample.Target));
  detailFactCheck.toEqual(detail);
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  const referencesCheck = expect(chat.memoryContext?.references);
  referencesCheck.toContainEqual({ scopeId, memoryId: MemoryExample.Target, revision: 1 });
  const next = await setup.call(headers, call, route);
  assert.equal(next.status, 403);
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), saved.sequence);
  await checkSupersededReceipt();
}

it.each([false, true])('saves one agent correction and recovers only its receipt (lost=%s)',
  savedAgentCorrection);

async function revokeCorrectionAtAppend()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  let intercepted = false;
  async function append(command: Parameters<typeof original>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Corrected) {
      intercepted = true;
      const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
        granteeKind: MemoryExample.Assistant, granteeId: MemoryExample.Assistant, revokedBy: ActorId.Alice };
      await setup.append(grantStream(DeliveryExample.Write, scopeId), MemoryEvent.GrantRevoked, fields);
    }
    return original(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  try {
    const response = await sendChange(request, token);
    assert.equal(intercepted, true);
    assert.equal(response.statusCode, 403);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    appends.mockRestore();
  }
}

it('refuses an agent correction revoked inside the append boundary', revokeCorrectionAtAppend);

/** Check both the saved event count and the change ID reported by the receipt. */
async function checkSingleCorrection(before: number)
{
  const rows = await history(setup.nats.store, `scope-${scopeId}`, MemoryExample.Silo);
  const additions = rows.filter(afterOriginal);
  function afterOriginal(row: (typeof rows)[number])
  {
    return row.sequence > before;
  }
  const additionsCheck = expect(additions);
  additionsCheck.toHaveLength(1);
  const afterCleanupReceipt = await correctionStatus();
  const afterCleanupCheck = expect(messageObjectSchema.parse(afterCleanupReceipt.json()));
  afterCleanupCheck.toMatchObject({ outcome: DeliveryExample.Accepted, revision: 2,
    changeId: additions[0]!.event.id });
}

async function racedCorrection(changed: boolean)
{
  memoryClock();
  const first = await changeRequest(MemoryTool.Correct, false);
  const second = structuredClone(first);
  if (changed) {
    second.body.params.arguments.text = 'Changed replacement';
  }
  const firstClaims = await preparedChangeClaims(first);
  const secondClaims = await preparedChangeClaims(second);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const firstToken = await setup.tokens.memoryContext(firstClaims, Date.now() + MemoryTime.PassMs);
  const secondToken = await setup.tokens.memoryContext(secondClaims, Date.now() + MemoryTime.PassMs);
  const entered = Promise.withResolvers<void>();
  const saved = Promise.withResolvers<void>();
  const originalHistory = commandHistory.commandHistory;
  let initialReads = 0;
  async function readCommand(...args: Parameters<typeof originalHistory>)
  {
    const state = await originalHistory(...args);
    if (args[1].principalKind !== DeliveryExample.Agent || initialReads >= 2) {
      return state;
    }
    initialReads += 1;
    assert.equal(state.original, undefined);
    // Give both commands the same unsaved state. Let the second reach its lock after
    // the first releases it, so it must discover the saved event through the locked read.
    if (initialReads === 1) {
      await entered.promise;
    } else {
      entered.resolve();
      await saved.promise;
    }
    return state;
  }
  const commandHistorySpy = vi.spyOn(commandHistory, 'commandHistory');
  commandHistorySpy.mockImplementation(readCommand);
  const originalCorrect = correctionCommands.correct;
  let calls = 0;
  async function correct(...args: Parameters<typeof originalCorrect>)
  {
    calls += 1;
    try {
      return await originalCorrect(...args);
    } finally {
      saved.resolve();
    }
  }
  const correctSpy = vi.spyOn(correctionCommands, 'correct');
  correctSpy.mockImplementation(correct);
  const firstResult = sendChange(first, firstToken);
  const secondResult = sendChange(second, secondToken);
  function endedBeforeBothEntered(): never
  {
    throw new Error('A correction finished before both requests entered the command');
  }
  const firstFinished = firstResult.then(endedBeforeBothEntered);
  const secondFinished = secondResult.then(endedBeforeBothEntered);
  let results: Awaited<ReturnType<typeof sendChange>>[];
  try {
    await Promise.race([entered.promise, firstFinished, secondFinished]);
    results = await Promise.all([firstResult, secondResult]);
  } finally {
    entered.resolve();
    saved.resolve();
    await Promise.all([firstResult, secondResult]);
  }
  assert.equal(calls, 2);
  assert.equal(initialReads, 2);
  const statuses = results.map(responseStatus);
  const statusesCheck = expect(statuses);
  statusesCheck.toContain(200);
  if (changed) {
    statusesCheck.toContain(403);
  }
  await checkSingleCorrection(before);
}

it.each([false, true])('saves one correction when command attempts race (changed=%s)', racedCorrection);

async function invalidCorrection(change: typeof invalidCorrections[number])
{
  await invalidChange(change);
}

it.each(invalidCorrections)('refuses an agent correction with %s', invalidCorrection);

async function removedDuringCorrectionStaging()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const token = await changeToken(request);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const originalCipher = crypto.createCipheriv;
  let staged = false;
  let removed = false;
  let unavailable = false;
  let stagedAccessChecks = 0;
  function createCipher(...args: Parameters<typeof originalCipher>)
  {
    const cipher = originalCipher(...args);
    staged = true;
    return cipher;
  }
  async function* readStream(...args: Parameters<typeof originalRead>)
  {
    if (staged && args[0] === DeliveryExample.Catalogue) {
      stagedAccessChecks += 1;
    }
    if (staged && !removed && args[0] === DeliveryExample.Catalogue) {
      removed = true;
      await setup.append(MemoryStream.Member, 'member.removed', {
        memberId: ActorId.Alice, removedBy: 'owner' });
    }
    if (removed && args[0] === MemoryStream.Assistant) {
      unavailable = true;
      throw new Error('Dependency unavailable');
    }
    yield* originalRead(...args);
  }
  const cipher = vi.spyOn(crypto, 'createCipheriv');
  cipher.mockImplementationOnce(createCipher);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  const corrections = vi.spyOn(correctionCommands, 'correct');
  try {
    const response = await sendChange(request, token);
    const correctionsCheck = expect(corrections);
    correctionsCheck.toHaveBeenCalledTimes(1);
    const refused = expect(corrections.mock.results[0]!.value);
    await refused.rejects.toBeInstanceOf(MemberAccessRefused);
    assert.equal(stagedAccessChecks, 1);
    assert.equal(removed, true);
    assert.equal(unavailable, true);
    assert.equal(response.statusCode, 403);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    corrections.mockRestore();
    reads.mockRestore();
    cipher.mockRestore();
  }
}

it('keeps a staged correction refused after member removal and a later dependency error',
  removedDuringCorrectionStaging);

async function correctionExpiresAtAppend()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const rows = await history(setup.nats.store, `scope-${scopeId}`, MemoryExample.Silo);
  const fields = z.object({ memoryId: z.string(), expiresAt: z.nullable(z.string()) });
  let expires = 0;
  for (const row of rows) {
    const fact = fields.parse(row.event.data);
    if (fact.memoryId === MemoryExample.Target) {
      expires = Date.parse(fact.expiresAt!);
    }
  }
  const expiresCheck = expect(expires);
  expiresCheck.toBeGreaterThan(Date.now());
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const token = await changeToken(request);
  const original = setup.nats.store.append.bind(setup.nats.store);
  const clock = vi.spyOn(Date, 'now');
  async function append(command: Parameters<typeof original>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Corrected) {
      clock.mockReturnValue(expires);
    }
    return original(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  try {
    const response = await sendChange(request, token);
    assert.equal(response.statusCode, 403, response.body);
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    appends.mockRestore();
    clock.mockRestore();
  }
}

it('refuses a correction whose loaded target expires inside append',
  { meta: { correctionExpiry: true } }, correctionExpiresAtAppend);

async function changedPendingCorrection()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockResolvedValueOnce({ status: DeliveryExample.Unavailable, cause: new Error('Reply lost') });
  try {
    const first = await sendChange(request);
    const firstCheck = expect(messageObjectSchema.parse(first.json()));
    firstCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Unconfirmed } } });
    request.body.params.arguments.text = 'Changed replacement';
    const changed = await sendChange(request);
    assert.equal(changed.statusCode, 403, changed.body);
    assert.equal(appends.mock.calls.length, 1);
    const latestReceipt = await correctionStatus();
    const receiptCheck = expect(messageObjectSchema.parse(latestReceipt.json()));
    receiptCheck.toEqual({ outcome: DeliveryExample.Unconfirmed });
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    appends.mockRestore();
  }
}

it('refuses changed input while an agent correction remains unknown', changedPendingCorrection);

async function correctionInvalidatesDependency()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await sendChange(request);
  assert.equal(response.statusCode, 403, response.body);
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

it('refuses a correction that would invalidate another loaded dependency',
  { meta: { correctionDependency: true } }, correctionInvalidatesDependency);
