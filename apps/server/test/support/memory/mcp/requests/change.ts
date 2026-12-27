/** @file Prepare signed Correct and Forget requests from the facts delivered to one turn. */

import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { expect, vi } from 'vitest';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { envelope } from '@opencrane/event-store/model-event';
import { verifyMemoryContext } from '@opencrane/memory-tools/tool-context';
import { parseMemoryRequest } from '@opencrane/models/mcp';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { ActorId, MessageField } from '../../../../conversations/examples.ts';
import { ContextExample } from '../../../../memory/context/examples.ts';
import { DeliveryExample } from '../../../../memory/delivery/examples.ts';
import { ordinaryMemberExample } from '../../../../memory/examples.ts';
import {
  MemoryEvent,
  MemoryExample,
  MemoryScope,
  MemoryServer,
  MemoryStream,
  MemoryTime,
  MemoryTool,
  ToolMode,
} from '../../../../memory/mcp/examples.ts';
import { correctTool, forgetTool, memoryCatalogue, recallTool } from '../../catalogue.ts';
import { eventTypeSchema } from '../contracts.ts';
import {
  app,
  call,
  headers,
  metadata,
  prepareMemoryAccess,
  publishMemory,
  route,
  scopeId,
  setup,
} from '../fixture.ts';
import type { ChangeInput, ChangeOperation, ChangeRequest, ChangedClaims } from './change.types.ts';
import { memoryBinding, preparationToken, prepareSignedMemory, recallClaims } from './recall.ts';
import { grantWrite, seedEvidence } from './remember.ts';

/** Check the named refusal for an unavailable or inconsistent Memory catalogue. */
const configurationRefused = 'memory_tool_configuration';

/** Save the loaded references and issue a proof for the selected revision. */
async function loadChangeFacts(revision: number, recordLoaded = true)
{
  if (revision === 2)
    await saveHumanCorrection(MemoryExample.Target);
  const data = { conversationId: MemoryExample.Conversation, turnId: MemoryExample.Turn,
    requesterId: ActorId.Alice,
    assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer, generation: 1,
      threadId: DeliveryExample.Thread,
    inputGeneration: 'change-input', projectionGeneration: 'projection', action: ContextExample.Prepared,
    delivery: null, callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
    byteCount: 0, hasOmissions: false, reason: MemoryExample.None };
  await seedEvidence(data);
  const additions = [{ scopeId, memoryId: MemoryExample.Target, revision },
    { scopeId, memoryId: MemoryExample.Pinned, revision: 1 }];
  const position = await setup.nats.store.head(`scope-${scopeId}`);
  const loaded = { ...data, action: ContextExample.Loaded, delivery: MemoryExample.InitialDelivery,
    additions,
    byteCount: 1, scopePositions: [{ scopeId, position }] };
  if (recordLoaded) {
    await seedEvidence(loaded);
  }
  // Build a proof for the seeded references without delivering a recall.
  const claims = await recallClaims(setup);
  const token = await preparationToken(setup, claims);
  const parsed = parseMemoryRequest(JSON.stringify(call), headers);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  return recallProof(testAuthConfig().cookieSecret, context, [additions[0]!], data.inputGeneration);
}

/** Prepare a Correct or Forget request under the reviewed tools and live grants. */
export async function changeRequest(operation: ChangeOperation, checkControl = true, revision = 1,
  recordLoaded = true)
{
  for (const tool of [recallTool, forgetTool, correctTool]) {
    await setup.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, { serverId: DeliveryExample.Server,
      connectionId: MemoryServer.Connection, toolName: tool.name, toolRevision: tool.revision,
      mode: ToolMode.Allow, setBy: ActorId.Alice });
  }
  await publishMemory(setup);
  await grantWrite(ordinaryMemberExample);
  await grantWrite(MemoryExample.Assistant);
  await prepareMemoryAccess();
  const recallProof = await loadChangeFacts(revision, recordLoaded);
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  const dependsOn = chat.memoryContext!.references;
  const target = dependsOn[0] ?? { scopeId, memoryId: MemoryExample.Target, revision };
  const input: ChangeInput = { scopeId, memoryId: target.memoryId,
    commandId: 'change', expectedRevision: target.revision, recallProof };
  if (operation === MemoryTool.Correct) {
    const dependencies = dependsOn.slice(1);
    Object.assign(input, { text: 'Replacement private canary', kind: DeliveryExample.Fact, pinned: false,
      expiresAt: null, dependsOn: dependencies });
  }
  const body = { ...call, params: { ...call.params, name: operation, arguments: input } };
  const requestHeaders = { ...headers, 'mcp-name': operation };
  const request = { body, requestHeaders, catalogue: memoryCatalogue };
  if (checkControl) {
    await changeToken(request);
  }
  return request;
}

/** Bind a request to the preparation returned by the private Memory server. */
export async function preparedChangeClaims(request: ChangeRequest, overrides: ChangedClaims = {})
{
  const parsed = parseMemoryRequest(JSON.stringify(request.body), request.requestHeaders);
  const dispatch = await memoryBinding(setup);
  dispatch.schemaDigest = request.catalogue.schemaDigest;
  const claims = { silo: MemoryExample.Silo, requester: ActorId.Alice, assistant: MemoryExample.Assistant,
    computer: MemoryExample.Computer, generation: 1, conversation: MemoryExample.Conversation,
      turn: MemoryExample.Turn,
    thread: DeliveryExample.Thread, operation: request.body.params.name,
    scopes: [request.body.params.arguments.scopeId], contentAccess: MemoryExample.Private,
    bodyDigest: parsed.bodyDigest, callId: metadata.callId, requestId: crypto.randomUUID(),
    contextPosition: 0, dispatch };
  const fields = await prepareSignedMemory(setup, claims, request.body, request.requestHeaders);
  return { ...claims, ...fields, ...overrides };
}

/** Sign a test pass for the prepared request and any deliberately changed claim. */
export async function changeToken(request: ChangeRequest, overrides: ChangedClaims = {})
{
  const claims = await preparedChangeClaims(request, overrides);
  return setup.tokens.memoryContext(claims, Date.now() + MemoryTime.PassMs);
}

/** Send the supplied pass or prepare a new one for this command. */
export async function sendChange(request: ChangeRequest, token?: string)
{
  const signed = token ?? await changeToken(request);
  const requestHeaders = { ...request.requestHeaders, 'x-memory-context': signed };
  return app.inject({ method: 'POST', url: route, headers: requestHeaders, payload: request.body });
}

/** Require an explicit refusal and check its reason when specified. */
export async function refusedChange(request: ChangeRequest, reason?: string)
{
  const response = await sendChange(request);
  assert.equal(response.statusCode, 403);
  const expected: { status: typeof MemoryExample.Refused; reason?: string } = {
    status: MemoryExample.Refused,
  };
  if (reason)
    expected.reason = reason;
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual(expected);
}

/** Verify that a policy change applies at both admission points. */
export async function changePolicy(value: typeof ToolMode.Ask | typeof ToolMode.Block,
  operation: ChangeOperation = MemoryTool.Correct)
{
  const request = await changeRequest(operation);
  const tool = operation === MemoryTool.Correct ? correctTool : forgetTool;
  await setup.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, { serverId: DeliveryExample.Server,
    connectionId: MemoryServer.Connection, toolName: operation, toolRevision: tool.revision,
    mode: value, setBy: ActorId.Alice });
  await publishMemory(setup);
  const position = await setup.nats.store.head(MemoryStream.Conversation);
  const appends = vi.spyOn(setup.nats.store, 'append');
  let reason: string | undefined;
  if (value === ToolMode.Ask) {
    reason = configurationRefused;
    const offeredHeaders = { ...request.requestHeaders, 'x-opencrane-tool-mode': ToolMode.Allow };
    request.requestHeaders = offeredHeaders;
  }
  await refusedChange(request, reason);
  const response = await setup.call(request.requestHeaders, request.body, route);
  assert.equal(response.status, 403);
  if (reason) {
    const parseCheck = expect(messageObjectSchema.parse(JSON.parse(response.text)));
    parseCheck.toEqual({ status: MemoryExample.Refused, reason });
  }
  assert.equal(await setup.nats.store.head(MemoryStream.Conversation), position);
  for (const [command] of appends.mock.calls) {
    const event = eventTypeSchema.parse(command.event);
    assert.notEqual(event.type, 'tool.approval_requested');
  }
  appends.mockRestore();
}

/** Save a member edit before checking an assistant’s stale proof. */
export async function saveHumanCorrection(memoryId: string)
{
  const data = { schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice, memoryId,
    revision: 2, expectedRevision: 1, supersedes: { memoryId, revision: 1 }, reason: MessageField.Human,
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [], dependsOn: [],
    ciphertext: 'A'.repeat(40), keyId: `key:${'a'.repeat(64)}` };
  const event = envelope(MemoryExample.Silo, `scope-${scopeId}`, DeliveryExample.Corrected, data);
  event.principal = { kind: MessageField.Human, id: ActorId.Alice };
  event.source = 'opencrane-server';
  await setup.nats.seed([event]);
}
