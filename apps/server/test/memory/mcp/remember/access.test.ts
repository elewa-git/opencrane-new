/** @file Require a valid proof and current write access when an assistant saves a fact. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  headers,
  keys,
  memberId,
  metadata,
  projection,
  publishMemory,
  route,
  scopeId,
  setup,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { grantStream } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { checkRecallProof } from '@opencrane/memory-recall/proof';
import { verifyMemoryContext } from '@opencrane/memory-tools/tool-context';
import { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { ActorId, Execution } from '../../../conversations/examples.ts';
import { memoryCatalogue, recallTool, rememberTool } from '../../../support/memory/catalogue.ts';
import { memoryFixtureDirectory } from '../../../support/memory/facts/memory-directory.ts';
import { eventTypeSchema } from '../../../support/memory/mcp/contracts.ts';
import {
  admittedRemember,
  backendRemember,
  contextRecord,
  grantWrite,
  loadedWrite,
  recalledRemember,
  rememberHeaders,
  rememberedSchema,
  signedRemember,
} from '../../../support/memory/mcp/requests/remember.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { ordinaryMemberExample } from '../../examples.ts';
import {
  MemoryEvent,
  MemoryExample,
  MemoryScope,
  MemoryServer,
  MemoryStream,
  MemoryTime,
  MemoryTool,
  ToolMode,
} from '../examples.ts';

/** Add an unexpected byte to the signature. */
const forgedProof = 'forged';
/** Replace the signature without changing its length. */
const replacedSignature = 'same-length-forgery';
/** Extend the proof with an unexpected segment. */
const extraSegment = 'extra-segment';
/** Use a fact which the caller did not receive. */
const unrecalledReference = 'unrecalled';
/** Supply a different revision of a fact that Recall returned. */
const wrongRevision = 'revision';

/** Verify the original request and capture the grant before injecting a concurrent revocation. */
async function prepareAdmissionWrite()
{
  const body = await recalledRemember('revoked-during-admission-read');
  const token = await signedRemember(body);
  const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const deadline = performance.now() + context.exp * MemoryTime.MillisecondCount - Date.now();
  const rights = await memoryRights(setup.nats.store, setup.binding, context, parsed, deadline);
  const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  return { body, context, rights, deadline, memory };
}

/** Cause the pending write to read an admission added during its final access check. */
async function admitConcurrentRecall()
{
  const fields = { serverId: DeliveryExample.Server, connectionId: MemoryServer.Connection,
    requestId: MemoryServer.ConcurrentRequestId, toolName: MemoryTool.Recall,
    toolRevision: recallTool.revision, schemaDigest: memoryCatalogue.schemaDigest,
    generation: MemoryServer.Generation };
  return setup.append(DeliveryExample.Catalogue, MemoryEvent.Admitted, fields);
}

/** Keep the command failure to compare with the grant and admission seen during the write. */
async function captureRefusal(
  attempt: ReturnType<typeof import('@opencrane/memory-changes/commands').remember>,
)
{
  try {
    await attempt;
  } catch (error) {
    if (!(error instanceof Error))
      throw error;
    return error;
  }
  return undefined;
}

/** Withdraw the assistant grant only after the pending command has sampled its position. */
async function revokePendingWrite(grantSubject: string)
{
  const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
    granteeKind: MemoryExample.Assistant, granteeId: MemoryExample.Assistant, revokedBy: ActorId.Alice };
  return setup.append(grantSubject, MemoryEvent.GrantRevoked, fields);
}

async function refusesRevocationWhileReadingAdmission()
{
  const { body, context, rights, deadline, memory } = await prepareAdmissionWrite();
  const grantSubject = grantStream(DeliveryExample.Write, scopeId);
  const scopeSubject = `scope-${scopeId}`;
  const scopePosition = await setup.nats.store.head(scopeSubject);
  const grantPosition = await setup.nats.store.head(grantSubject);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let finalCheck = false;
  let grantSamples = 0;
  let sampledGrantPosition: number | undefined;
  let admission: Awaited<ReturnType<typeof setup.append>> | undefined;
  let revoked: Awaited<ReturnType<typeof setup.append>> | undefined;
  async function confirmWrite()
  {
    finalCheck = true;
    return rights.confirm();
  }
  async function readHead(subject?: string, readDeadline?: number,
    includeConversationCloses?: boolean)
  {
    // Add another call after currentAuthority has checked the write grant once.
    // The next sample belongs to the final check before memory.written.
    if (finalCheck && subject === DeliveryExample.Catalogue && grantSamples === 1 && !admission) {
      admission = await admitConcurrentRecall();
    }
    const position = await originalHead(subject, readDeadline, includeConversationCloses);
    if (finalCheck && subject === grantSubject) {
      grantSamples += 1;
      if (grantSamples === 2)
        sampledGrantPosition = position;
    }
    return position;
  }
  async function* readStream(subject: string, from?: number, readDeadline?: number,
    includeConversationCloses?: boolean)
  {
    const rows = originalRead(subject, from, readDeadline, includeConversationCloses);
    for await (const row of rows) {
      // Save the revocation only after all stream positions were sampled.
      if (subject === DeliveryExample.Catalogue && row.event.id === admission?.id && !revoked) {
        assert.equal(sampledGrantPosition, grantPosition);
        revoked = await revokePendingWrite(grantSubject);
      }
      yield row;
    }
  }
  const agent = { deadline, conversation: context.conversation, turn: context.turn,
    requestId: context.requestId, confirm: confirmWrite, checkAccess: rights.writeAuthority! };
  const { remember } = await import('@opencrane/memory-changes/commands');
  const { scopeId: _scope, recallProof: _proof, ...command } = body.params.arguments;
  const head = vi.spyOn(setup.nats.store, 'head');
  head.mockImplementation(readHead);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  const appends = vi.spyOn(setup.nats.store, 'append');
  try {
    const attempt = remember(memory, ActorId.Alice, rights.scope, command, agent);
    const refusal = await captureRefusal(attempt);
    const admissionCheck = expect(admission);
    admissionCheck.toBeDefined();
    const revokedCheck = expect(revoked);
    revokedCheck.toBeDefined();
    const refusalCheck = expect(refusal);
    refusalCheck.toBeInstanceOf(Error);
    refusalCheck.toMatchObject({ message: 'Authority changed' });
    assert.equal(await originalHead(scopeSubject), scopePosition);
    for (const [saved] of appends.mock.calls) {
      assert.notEqual(eventTypeSchema.parse(saved.event).type, MemoryExample.Written);
    }
  } finally {
    appends.mockRestore();
    reads.mockRestore();
    head.mockRestore();
    if (revoked) {
      await setup.auth.handler.handle(revoked, setup.db);
      await grantWrite(MemoryExample.Assistant);
    }
  }
}

it('refuses remember when another admission masks a saved write revocation',
  refusesRevocationWhileReadingAdmission);

it('keeps admitted personal commands separate from human commands',
  async function governedRemember()
  {
    const reservationsBefore = setup.actor.state.reservations.length;
    const body = await recalledRemember('agent-command');
    const { scopeId: _scope, recallProof: _proof, ...command } = body.params.arguments;
    const humanInput = { ...command, sources: [], dependsOn: [] };
    const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
    const options = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
      binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
    const { remember } = await import('@opencrane/memory-changes/commands');
    const human = await remember(options, ActorId.Alice, scope, humanInput);
    const first = await admittedRemember(body);
    assert.equal(first.statusCode, 200, first.body);
    const saved = rememberedSchema.parse(first.json()).result.structuredContent;
    assert.equal(saved.outcome, 'saved');
    assert.notEqual(saved.memoryId, human.memoryId);
    const repeat = await admittedRemember(body);
    assert.equal(repeat.statusCode, 200, repeat.body);
    const repeatCheck = expect(messageObjectSchema.parse(repeat.json()));
    repeatCheck.toEqual(messageObjectSchema.parse(first.json()));
    const rows: StoredEvent[] = [];
    for await (const row of setup.nats.store.readStream(`scope-${scopeId}`)) {
      if (row.event.id === saved.memoryId)
        rows.push(row);
    }
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(1);
    const eventCheck = expect(rows[0]?.event);
    eventCheck.toMatchObject({ principal: { kind: DeliveryExample.Agent, id: ActorId.Alice },
      correlation: { conversation: MemoryExample.Conversation, turn: MemoryExample.Turn },
      data: { dependsOn: body.params.arguments.dependsOn, sources: [] } });
    const changedArguments = { ...body.params.arguments, text: 'Different fact' };
    const changed = { ...body, params: { ...body.params, arguments: changedArguments } };
    assert.equal((await admittedRemember(changed)).statusCode, 403);
    await setup.runner.run(projection);
    const reservationsCheck = expect(setup.actor.state.reservations);
    reservationsCheck.toHaveLength(reservationsBefore);
  });

async function incomplete()
{
  const body = await recalledRemember('incomplete-evidence');
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    const response = await backendRemember(body);
    assert.equal(response.statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    append.mockRestore();
  }
}

it('refuses a selective proof without complete evidence of loaded memory', incomplete);

/** Require the expected refusal for each change to the proof or its references. */
const invalidLineage = [
  [forgedProof, 'Recall proof signature length invalid'],
  [replacedSignature, 'Recall proof signature invalid'],
  [extraSegment, 'Recall proof structure invalid'],
  [MemoryExample.Missing, 'Recall proof dependencies missing'],
  [unrecalledReference, 'Recall proof dependency not returned'],
  [wrongRevision, 'Recall proof dependency not returned'],
  [DeliveryExample.WrongCollection, 'Recall proof dependency scope mismatch'],
];
async function refusesLineage(change: string, reason: string)
{
  const body = await recalledRemember(`invalid-${change}`);
  const argumentsValue = { ...body.params.arguments };
  if (change === forgedProof)
    argumentsValue.recallProof += 'x';
  if (change === replacedSignature) {
    const [encoded, signed] = argumentsValue.recallProof.split('.');
    const wrong = Buffer.from(signed!, 'base64url');
    wrong[0] = wrong[0]! ^ 1;
    const wrongCheck = expect(wrong);
    wrongCheck.toHaveLength(32);
    argumentsValue.recallProof = `${encoded!}.${wrong.toString('base64url')}`;
  }
  if (change === extraSegment)
    argumentsValue.recallProof += '.extra';
  if (change === DeliveryExample.WrongCollection) {
    argumentsValue.dependsOn = [{ ...argumentsValue.dependsOn[0]!, scopeId: 'c'.repeat(64) }];
  }
  if (change === MemoryExample.Missing)
    argumentsValue.dependsOn = [];
  if (change === unrecalledReference) {
    argumentsValue.dependsOn = [{ scopeId, memoryId: 'fact_20', revision: 1 }];
  }
  if (change === wrongRevision) {
    argumentsValue.dependsOn = [{ ...argumentsValue.dependsOn[0]!, revision: 2 }];
  }
  const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
  const token = await signedRemember(changed);
  const parsed = parseMemoryRequest(JSON.stringify(changed), rememberHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const config = testAuthConfig();
  const recorded = await contextRecord();
  function validateReferences()
  {
    const claim = { inputGeneration: recorded.inputGeneration };
    checkRecallProof(config.cookieSecret, context, argumentsValue.recallProof,
      argumentsValue.dependsOn, claim);
  }
  // Check the reason separately because the endpoint returns the same refusal for every proof.
  const validateReferencesCheck = expect(validateReferences);
  validateReferencesCheck.toThrow(reason);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(changed)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    append.mockRestore();
  }
}

it.each(invalidLineage)('requires signed recalled references before a write: %s', refusesLineage);

async function refusesHumanSource()
{
  const body = await recalledRemember('invalid-human-source');
  const source = { memberId: ActorId.Alice, commandId: body.params.arguments.commandId };
  const argumentsValue = { ...body.params.arguments };
  const humanSources = { sources: [source] };
  Object.assign(argumentsValue, humanSources);
  const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(changed)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
  }
}

it('refuses an agent claim of a human source before a write', refusesHumanSource);

async function refusesWriteGrant(granteeKind: string)
{
  const body = await recalledRemember(`revoked-write-${granteeKind}`);
  const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
  const revoked = await setup.append(grantStream(DeliveryExample.Write, scopeId), MemoryEvent.GrantRevoked, {
    resourceType: DeliveryExample.Write, resourceId: scopeId, granteeKind, granteeId,
      revokedBy: ActorId.Alice });
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(body)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal((await setup.call(rememberHeaders, body, route)).status, 403);
  } finally {
    append.mockRestore();
    await setup.auth.handler.handle(revoked, setup.db);
    await grantWrite(granteeKind);
  }
}

it.each([ordinaryMemberExample, MemoryExample.Assistant])(
  'requires current write grants for the %s', refusesWriteGrant);

it('keeps personal recall proof out of shared writes and forged shared-only contexts',
  async function refusesSharedRemember()
  {
    const body = await recalledRemember('shared-refusal');
    const argumentsValue = { ...body.params.arguments,
      scopeId: memoryScopeId(MemoryExample.Silo, MemoryScope.Notes, MemoryExample.Assistant) };
    const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      const scopes = [argumentsValue.scopeId];
      assert.equal((await backendRemember(changed, { scopes })).statusCode, 403);
      assert.equal((await backendRemember(body, { contentAccess: 'shared_only' })).statusCode, 403);
      const appendCheck = expect(append);
      appendCheck.not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
    }
  });

async function refusesChangedWrite(change: string)
{
  const body = await loadedWrite(`during-write-${change}`);
  const originalLock = setup.db.lock!.bind(setup.db);
  let revoked: Awaited<ReturnType<typeof setup.append>> | undefined;
  async function changedLock<Result>(name: string,
    work: (db: import('@opencrane/projections/db').Db) => Promise<Result>,
    options?: Parameters<typeof originalLock>[2])
  {
    if (change === MemoryExample.Expiry) {
      await pause(MemoryTime.LateWriteMs);
    } else {
      revoked = await setup.append(grantStream(DeliveryExample.Write, scopeId), MemoryEvent.GrantRevoked, {
        resourceType: DeliveryExample.Write, resourceId: scopeId, granteeKind: MemoryExample.Assistant,
        granteeId: MemoryExample.Assistant, revokedBy: ActorId.Alice });
    }
    return originalLock(name, work, options);
  }
  const lock = vi.spyOn(setup.db, 'lock');
  lock.mockImplementation(changedLock);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(body)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
    lock.mockRestore();
    if (revoked) {
      await setup.auth.handler.handle(revoked, setup.db);
      await grantWrite(MemoryExample.Assistant);
    }
  }
}

it.each([MemoryExample.Expiry, 'revocation'])('checks the original capability immediately before saving: %s',
  refusesChangedWrite);

it('refuses a recall proof from another live thread with an otherwise valid signed call',
  async function refusesOtherThreadProof()
  {
    const body = await recalledRemember('other-thread-proof');
    await setup.append(MemoryStream.Conversation, 'agent.turn_started', {
      assistantId: MemoryExample.Assistant, conversationId: MemoryExample.Conversation,
        turnId: MemoryExample.OtherTurn });
    await setup.append(MemoryStream.Computer, 'computer.turn_started', {
      assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer,
        conversationId: MemoryExample.Conversation,
      turnId: MemoryExample.OtherTurn, threadId: MemoryExample.OtherThread, requesterId: ActorId.Alice,
        task: MemoryExample.ChatTurn,
      payingGroupId: MemoryExample.PersonalPayer, executionMode: Execution.Restricted });
    const otherMetadata = { ...metadata, threadId: MemoryExample.OtherThread };
    const changed = { ...body, params: { ...body.params, _meta: otherMetadata } };
    const overrides = { turn: MemoryExample.OtherTurn, thread: MemoryExample.OtherThread };
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      assert.equal((await backendRemember(changed, overrides)).statusCode, 403);
      const appendCheck = expect(append);
      appendCheck.not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
    }
  });

it('recovers an agent command after a saved append loses its reply', async function lostAgentReply()
{
  const body = await recalledRemember('lost-agent-reply');
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  async function loseReply(command: Parameters<typeof originalAppend>[0])
    : Promise<Awaited<ReturnType<typeof originalAppend>>>
  {
    await originalAppend(command);
    throw new Error('Reply lost');
  }
  const append = vi.spyOn(setup.nats.store, 'append');
  append.mockImplementationOnce(loseReply);
  let responseBody: ReturnType<typeof rememberedSchema.parse>;
  try {
    const response = await admittedRemember(body);
    const appendCheck = expect(append);
    appendCheck.toHaveBeenCalledTimes(1);
    assert.equal(response.statusCode, 200, response.body);
    responseBody = rememberedSchema.parse(response.json());
    assert.equal(responseBody.result.structuredContent.outcome, DeliveryExample.Unconfirmed);
  } finally {
    append.mockRestore();
  }
  const { reconcileCommands } = await import('@opencrane/memory-changes/recovery');
  const options = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  await pause(MemoryTime.LateWriteMs);
  await reconcileCommands(options);
  const unconfirmed = responseBody.result.structuredContent;
  assert.equal(existsSync(`${options.keyDirectory}/command-${unconfirmed.memoryId}.json`), false);
  const recovered = await admittedRemember(body);
  assert.equal(recovered.statusCode, 200, recovered.body);
  assert.equal(rememberedSchema.parse(recovered.json()).result.structuredContent.outcome, 'saved');
  await setup.runner.run(projection);
});

async function refusesRememberPolicy(policy: typeof ToolMode.Ask | typeof ToolMode.Block)
{
  const body = await recalledRemember(`remember-policy-${policy}`);
  const fields = { serverId: DeliveryExample.Server, connectionId: MemoryServer.Connection,
    toolName: MemoryTool.Remember,
    toolRevision: rememberTool.revision, mode: policy, setBy: ActorId.Alice };
  await setup.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, fields);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(body)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal((await setup.call(rememberHeaders, body, route)).status, 403);
    const discovery = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: metadata } };
    const listHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
    const response = await setup.call(listHeaders, discovery, route);
    assert.equal(response.status, 200, response.text);
    const textCheck = expect(response.text);
    textCheck.toContain(MemoryTool.Recall);
    textCheck.not.toContain(MemoryTool.Remember);
  } finally {
    append.mockRestore();
    const allowed = { ...fields, mode: ToolMode.Allow };
    await setup.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, allowed);
    await publishMemory(setup);
  }
}

it.each([ToolMode.Ask, ToolMode.Block] as const)('refuses remember policy %s without an approval',
  refusesRememberPolicy);

async function listsRecallWithSlowCatalogueReads()
{
  const fields = { serverId: DeliveryExample.Server, connectionId: MemoryServer.Connection,
    toolName: MemoryTool.Remember,
    toolRevision: rememberTool.revision, mode: ToolMode.Block, setBy: ActorId.Alice };
  await setup.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, fields);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  async function* delayedCatalogueRead(...args: Parameters<typeof originalRead>)
  {
    if (args[0] === DeliveryExample.Catalogue && args[1] === 1) {
      await pause(300);
    }
    yield* originalRead(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(delayedCatalogueRead);
  try {
    const discovery = { jsonrpc: '2.0', id: 1, method: 'tools/list',
      params: { _meta: metadata } };
    const listHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
    const response = await setup.call(listHeaders, discovery, route);
    assert.equal(response.status, 200, response.text);
    const textCheck = expect(response.text);
    textCheck.toContain(MemoryTool.Recall);
    textCheck.not.toContain(MemoryTool.Remember);
  } finally {
    reads.mockRestore();
    const allowed = { ...fields, mode: ToolMode.Allow };
    await setup.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, allowed);
    await publishMemory(setup);
  }
}

it('lists recall with blocked remember and slow catalogue reads', listsRecallWithSlowCatalogueReads);

it('refuses a valid recalled reference after its revision key is destroyed',
  async function destroyedDependency()
  {
    const body = await recalledRemember('destroyed-dependency');
    const dependency = body.params.arguments.dependsOn[0]!;
    const identity = { silo: MemoryExample.Silo, ...dependency, scopeKind: MemoryScope.Person,
      ownerId: ActorId.Alice };
    keys.delete(identity);
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      assert.equal((await backendRemember(body)).statusCode, 403);
      const appendCheck = expect(append);
      appendCheck.not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
      await setup.runner.rebuild(projection);
    }
  });
