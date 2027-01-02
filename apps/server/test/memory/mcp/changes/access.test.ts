/** @file Check access, policy and target proofs before changing an existing fact. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  mode,
  publishMemory,
  scopeId,
  setup,
  teamFixture,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import { verifyMemoryContext } from '@opencrane/memory-tools/tool-context';
import { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { reviewCatalogue } from '@opencrane/models-runtime-fixture';
import { catalogueEvidence } from '@opencrane/models-runtime-fixture/catalogue';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { AccessCase, ActorId, AssistantKind } from '../../../conversations/examples.ts';
import { forgetTool, recallTool } from '../../../support/memory/catalogue.ts';
import {
  changePolicy,
  changeRequest,
  changeToken,
  refusedChange,
  saveHumanCorrection,
  sendChange,
} from '../../../support/memory/mcp/requests/change.ts';
import type { ChangeOperation } from '../../../support/memory/mcp/requests/change.types.ts';
import { coldLookupClock } from '../../../support/memory/mcp/requests/recall.ts';
import {
  contextRecord,
  grantWrite,
  seedEvidence,
} from '../../../support/memory/mcp/requests/remember.ts';
import { ContextExample } from '../../context/examples.ts';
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

/** Use the evidence from a previous lookup. */
const olderProof = 'old';
/** Present evidence for a different command. */
const otherInput = 'input';
/** Include the target revision among its own dependencies. */
const selfReference = 'self';
/** Supply only part of the evidence which the assistant received. */
const partialEvidence = 'selective';

async function preparesColdChangeGrant(operation: ChangeOperation)
{
  const subject = grantStream(DeliveryExample.Write, scopeId);
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  let coldRead = false;
  async function* readStream(...args: Parameters<typeof original>)
  {
    if (args[0] === subject && !coldRead) {
      coldRead = true;
      // Reproduce a first grant lookup taking longer than the signed pass lasts.
      await pause(MemoryTime.SlowReadMs);
    }
    yield* original(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  try {
    await changeRequest(operation);
    assert.equal(coldRead, true);
  } finally {
    reads.mockRestore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'finishes a cold write-grant lookup before signing the valid %s control', preparesColdChangeGrant);

async function preparesColdChangeReceipt(operation: ChangeOperation)
{
  const original = setup.auth.applied.bind(setup.auth);
  let coldRead = false;
  async function applied(eventId: string)
  {
    if (!coldRead) {
      coldRead = true;
      // Reproduce a first IAM receipt lookup taking longer than the signed pass lasts.
      await pause(MemoryTime.SlowReadMs);
    }
    return original(eventId);
  }
  const receipts = vi.spyOn(setup.auth, 'applied');
  receipts.mockImplementation(applied);
  try {
    await changeRequest(operation);
    assert.equal(coldRead, true);
  } finally {
    receipts.mockRestore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'finishes a cold IAM receipt lookup before signing the valid %s control',
  preparesColdChangeReceipt);

async function changeGrant(resourceType: string, granteeKind: string, recorded: boolean)
{
  const request = await changeRequest(MemoryTool.Forget);
  const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
  const subject = grantStream(resourceType, scopeId);
  const data = { resourceType, resourceId: scopeId, granteeKind, granteeId, revokedBy: ActorId.Alice };
  if (recorded) {
    // Leave OpenFGA allowed to prove that the saved grant is checked separately.
    await setup.append(subject, MemoryEvent.GrantRevoked, data);
  } else {
    const event = envelope(MemoryExample.Silo, subject, MemoryEvent.GrantRevoked, data);
    await setup.auth.handler.handle(event, setup.db);
  }
  await refusedChange(request);
}

/** Vary the grant, its holder and whether the change is already recorded. */
const changeGrants = [
  [DeliveryExample.Read, ordinaryMemberExample, true],
  [DeliveryExample.Read, MemoryExample.Assistant, true],
  [DeliveryExample.Write, ordinaryMemberExample, true],
  [DeliveryExample.Write, MemoryExample.Assistant, true],
  [DeliveryExample.Read, ordinaryMemberExample, false],
  [DeliveryExample.Read, MemoryExample.Assistant, false],
  [DeliveryExample.Write, ordinaryMemberExample, false],
  [DeliveryExample.Write, MemoryExample.Assistant, false],
] as const;
it.each(changeGrants)('checks %s for %s (recorded=%s) before forget', changeGrant);

async function changeGrantDuringLineage(operation: ChangeOperation, restore: boolean,
  recorded = true)
{
  const request = await changeRequest(operation);
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  const scopeSubject = `scope-${scopeId}`;
  const before = await setup.nats.store.head(scopeSubject);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let scopeChecked = false;
  let originalDeadline: number | undefined;
  let changed = false;
  let finished = false;
  async function* readStream(subject: string, from?: number, deadline?: number,
    includeConversationCloses?: boolean)
  {
    const lineageRead = scopeChecked && !changed && subject === MemoryStream.Conversation;
    if (lineageRead) {
      assert.equal(from, chat.sequence + 1);
      assert.equal(includeConversationCloses, true);
      assert.equal(deadline, originalDeadline);
      changed = true;
      const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
        granteeKind: MemoryExample.Assistant, granteeId: MemoryExample.Assistant, revokedBy: ActorId.Alice };
      const subject = grantStream(DeliveryExample.Write, scopeId);
      let revoked = envelope(MemoryExample.Silo, subject, MemoryEvent.GrantRevoked, fields);
      if (recorded) {
        revoked = await setup.append(subject, MemoryEvent.GrantRevoked, fields);
      }
      await setup.auth.handler.handle(revoked, setup.db);
      if (restore) {
        await grantWrite(MemoryExample.Assistant);
      }
    }
    yield* originalRead(subject, from, deadline, includeConversationCloses);
    // Wait for target validation so the change happens in the final conversation-tail read.
    if (subject === scopeSubject && !scopeChecked) {
      scopeChecked = true;
      originalDeadline = deadline;
    }
    if (lineageRead) {
      const nowCheck = expect(performance.now());
      nowCheck.toBeLessThan(originalDeadline!);
      finished = true;
    }
  }
  // Install the race after preparation so it exercises the final signed check.
  const token = await changeToken(request);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  try {
    const response = await sendChange(request, token);
    assert.equal(changed, true);
    assert.equal(finished, true);
    assert.equal(response.statusCode, 403);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
    assert.equal(await setup.nats.store.head(scopeSubject), before);
  } finally {
    reads.mockRestore();
  }
}

/** Check both changes when a dependency grant is withdrawn and restored. */
const changedLineageGrants = [
  [MemoryTool.Correct, false], [MemoryTool.Correct, true], [MemoryTool.Forget, false],
  [MemoryTool.Forget, true],
] as const;
it.each(changedLineageGrants)(
  'refuses %s when its write grant changes during the lineage read (restored=%s)',
  changeGrantDuringLineage);

async function changesIamDuringLineage(operation: ChangeOperation)
{
  await changeGrantDuringLineage(operation, false, false);
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'rechecks current IAM permissions during final %s validation', changesIamDuringLineage);

async function preparesLineageObservation(operation: ChangeOperation)
{
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  const clock = coldLookupClock();
  let observe = false;
  let delayed = false;
  async function head(subject?: string, deadline?: number, includeConversationCloses?: boolean)
  {
    if (observe && !delayed && deadline === undefined && subject === `scope-${scopeId}`) {
      delayed = true;
      clock.advance();
    }
    return originalHead(subject, deadline, includeConversationCloses);
  }
  const originalContext = setup.tokens.memoryContext.bind(setup.tokens);
  async function memoryContext(...args: Parameters<typeof originalContext>)
  {
    const signed = await originalContext(...args);
    // Start observing after the valid control; the next scope read belongs to test setup.
    if (args[0]['operation'] === operation)
      observe = true;
    return signed;
  }
  const positions = vi.spyOn(setup.nats.store, 'head');
  positions.mockImplementation(head);
  const contexts = vi.spyOn(setup.tokens, 'memoryContext');
  contexts.mockImplementation(memoryContext);
  try {
    await changeGrantDuringLineage(operation, false);
    assert.equal(delayed, true);
  } finally {
    contexts.mockRestore();
    positions.mockRestore();
    clock.restore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'finishes the %s lineage test observations before signing its request',
  preparesLineageObservation);

async function correctPolicy(value: typeof ToolMode.Ask | typeof ToolMode.Block)
{
  await changePolicy(value);
}

it.each([ToolMode.Ask, ToolMode.Block] as const)('checks correct policy independently of recall: %s',
  correctPolicy);

async function changeScope(kind: typeof MemoryScope.Group | typeof MemoryScope.Notes, loaded: boolean)
{
  const assistant = await history(setup.nats.store, MemoryStream.Assistant, MemoryExample.Silo);
  const dataCheck = expect(assistant[0]?.event.data);
  dataCheck.toMatchObject({ kind: AssistantKind.Team });
  const request = await changeRequest(MemoryTool.Forget);
  const owner = kind === MemoryScope.Group ? AccessCase.Sales : MemoryExample.Assistant;
  const otherScope = memoryScopeId(MemoryExample.Silo, kind, owner);
  if (loaded) {
    const saved = await contextRecord();
    const loadedEvidence = { ...saved, action: ContextExample.Loaded, delivery: MemoryTool.Recall,
      callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), byteCount: 1,
      additions: [{ scopeId: otherScope, memoryId: 'other', revision: 1 }],
      scopePositions: [{ scopeId: otherScope, position: 0 }] };
    await seedEvidence(loadedEvidence);
    await refusedChange(request);
  } else {
    request.body.params.arguments.scopeId = otherScope;
    await refusedChange(request, MemoryExample.PersonalOnly);
  }
}

it.each([[MemoryScope.Group, false], [MemoryScope.Notes, false], [MemoryScope.Group, true]] as const)(
  'refuses %s scope (already loaded=%s) for forget',
  teamFixture, changeScope);

async function changedTargetProof(change: string)
{
  const currentRevision = change === olderProof ? 2 : 1;
  const request = await changeRequest(MemoryTool.Forget, true, currentRevision);
  const input = request.body.params.arguments;
  const saved = await contextRecord();
  const token = await changeToken(request);
  const parsed = parseMemoryRequest(JSON.stringify(request.body), request.requestHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  let generation = saved.inputGeneration;
  let memoryId = String(input.memoryId);
  const revision = 1;
  if (change === MemoryExample.Turn)
    context.turn = MemoryExample.OtherTurn;
  if (change === MemoryExample.Computer)
    context.generation = 2;
  if (change === otherInput)
    generation = 'other-input';
  if (change === MemoryExample.Missing) {
    const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
      MemoryExample.Turn);
    memoryId = chat.memoryContext!.references[1]!.memoryId;
  }
  if (change === DeliveryExample.Unloaded) {
    memoryId = 'fact_20';
    input.memoryId = memoryId;
  }
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  input.recallProof = recallProof(testAuthConfig().cookieSecret, context,
    [{ memoryId, revision }], generation);
  await refusedChange(request);
}

it.each([MemoryExample.Turn, MemoryExample.Computer, otherInput, olderProof,
  MemoryExample.Missing, DeliveryExample.Unloaded])(
  'refuses a target proof with %s evidence', changedTargetProof);

async function correctionDependencies(change: typeof selfReference | typeof partialEvidence)
{
  const request = await changeRequest(MemoryTool.Correct);
  const input = request.body.params.arguments;
  const reference = z.object({ scopeId: z.string(), memoryId: z.string(), revision: z.number() });
  const references = z.array(reference);
  const dependencies = references.parse(input.dependsOn);
  if (change === selfReference) {
    dependencies.push({ scopeId, memoryId: String(input.memoryId), revision: 1 });
  } else {
    dependencies.pop();
  }
  input.dependsOn = dependencies;
  await refusedChange(request);
}

it.each([selfReference, partialEvidence] as const)(
  'refuses %s correction dependencies', correctionDependencies);

async function changedBeforeBackend()
{
  const request = await changeRequest(MemoryTool.Forget);
  const token = await changeToken(request);
  await saveHumanCorrection(String(request.body.params.arguments.memoryId));
  const response = await sendChange(request, token);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
}

it('refuses a human correction saved after signing and before the backend check',
  changedBeforeBackend);

async function wrongChangeOperation()
{
  const request = await changeRequest(MemoryTool.Correct);
  // Use forget's references so a dependency refusal cannot hide a missing operation check.
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  request.body.params.arguments.dependsOn = chat.memoryContext!.references;
  const token = await changeToken(request, { operation: MemoryTool.Forget });
  const response = await sendChange(request, token);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
}

it('refuses a forget pass with a correct body', wrongChangeOperation);

async function strictChangeInputs(operation: ChangeOperation)
{
  const request = await changeRequest(operation);
  const input = request.body.params.arguments;
  input.unexpected = true;
  function parse()
  {
    return parseMemoryRequest(JSON.stringify(request.body), request.requestHeaders);
  }
  const parseCheck = expect(parse);
  parseCheck.toThrow();
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)('keeps %s inputs strict', strictChangeInputs);

async function missingChangeTool()
{
  const request = await changeRequest(MemoryTool.Correct);
  const catalogue = catalogueEvidence([recallTool, forgetTool]);
  await setup.append(DeliveryExample.Catalogue, 'mcp.server_discovered', { serverId: DeliveryExample.Server,
    connectionId: MemoryServer.Connection, accountMode: MemoryExample.None, ...catalogue });
  await reviewCatalogue(setup, DeliveryExample.Server);
  await mode(setup, ToolMode.Allow);
  await publishMemory(setup);
  request.catalogue = catalogue;
  await refusedChange(request);
}

it('denies correct when the reviewed catalogue has no correct tool', missingChangeTool);
