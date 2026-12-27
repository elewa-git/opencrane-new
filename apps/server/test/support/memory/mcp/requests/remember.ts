/** @file Prepare authenticated Remember commands with the facts loaded during one turn. */

import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { expect } from 'vitest';
import { z } from 'zod';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import {
  memoryContextRecordedEventSchema,
} from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import { verifyMemoryContext } from '@opencrane/memory-tools/tool-context';
import { parseMemoryRequest } from '@opencrane/models/mcp';
import { memoryRights } from '@opencrane/models/memory-context';
import { ActorId, Execution, SharedEvent } from '../../../../conversations/examples.ts';
import { ContextExample } from '../../../../memory/context/examples.ts';
import { DeliveryExample } from '../../../../memory/delivery/examples.ts';
import { ordinaryMemberExample } from '../../../../memory/examples.ts';
import {
  MemoryExample,
  MemoryServer,
  MemoryStream,
  MemoryTime,
  MemoryTool,
} from '../../../../memory/mcp/examples.ts';
import { memoryFixtureDirectory } from '../../facts/memory-directory.ts';
import {
  app,
  call,
  headers,
  memberId,
  metadata,
  prepareMemoryAccess,
  prepareRecallPage,
  route,
  scopeId,
  setup,
} from '../fixture.ts';
import type { ChangedClaims, RememberReply } from './change.types.ts';
import { memoryBinding, signedRecall } from './recall.ts';

/** Supply a default command ID when the test loads every known dependency. */
const fullProof = 'complete-lineage';

/** Read the receipt without assuming that the caller received a successful reply. */
export const rememberedSchema = z.object({ result: z.object({ structuredContent: z.object({
  outcome: z.string(), memoryId: z.string(), changeId: z.optional(z.string()) }) }) });
/** Extract the proof and exact fact revisions returned by Recall. */
export const recallProofSchema = z.object({ result: z.object({ structuredContent: z.object({
  recallProof: z.string(), facts: z.array(z.object({ memoryId: z.string(), revision: z.number() }))
}) }) });
/** Use the Remember operation while retaining the original thread metadata. */
export const rememberHeaders = { ...headers, 'mcp-name': MemoryTool.Remember };
/** Allow the chosen member or assistant to save a fact in the private scope. */
export async function grantWrite(granteeKind: string)
{
  const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
  const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
    granteeKind, granteeId, grantedBy: ActorId.Alice };
  const grant = await setup.append(grantStream(DeliveryExample.Write, scopeId), SharedEvent.GrantGiven,
    fields);
  await setup.auth.handler.handle(grant, setup.db);
}

type RecalledFact = z.output<typeof recallProofSchema>['result']['structuredContent']['facts'][number];

/** Select an original fact unaffected by earlier derived writes. */
function independentFact(fact: RecalledFact)
{
  return fact.memoryId.startsWith('fact_');
}

// Avoid loading a full result page just to prepare a write's proof.
/** Prepare a Remember request from the real Recall response and its proof. */
export async function recalledRemember(commandId: string, query: string = MemoryExample.Query)
{
  await grantWrite(ordinaryMemberExample);
  await grantWrite(MemoryExample.Assistant);
  await prepareMemoryAccess();
  await prepareRecallPage(query);
  const recallArguments = { ...call.params.arguments, query, limit: 2 };
  const selectedCall = { ...call, params: { ...call.params, arguments: recallArguments } };
  // Issue the setup recall directly so gateway admission does not spend its short pass.
  const token = await signedRecall(setup, undefined, selectedCall);
  const requestHeaders = { ...headers, 'x-memory-context': token };
  const request = { method: 'POST' as const, url: route,
    headers: requestHeaders, payload: selectedCall };
  const response = await app.inject(request);
  assert.equal(response.statusCode, 200, response.body);
  const page = recallProofSchema.parse(response.json()).result.structuredContent;
  if (query === MemoryExample.Query) {
    // Keep two loaded facts so a one-fact proof remains incomplete.
    const factsCheck = expect(page.facts);
    factsCheck.toHaveLength(2);
  }
  // Choose an original test fact. Earlier tests deliberately erase sources of derived facts.
  const fact = page.facts.find(independentFact)!;
  const dependency = { scopeId, memoryId: fact.memoryId, revision: fact.revision };
  const argumentsValue = { scopeId, commandId, text: 'Derived deliveries fact', kind: DeliveryExample.Fact,
    pinned: false, expiresAt: null, sources: [], dependsOn: [dependency],
    recallProof: page.recallProof };
  return { ...call, params: { ...call.params, name: MemoryTool.Remember, arguments: argumentsValue } };
}

/** Sign the specific write and dispatch binding for one active turn. */
export async function signedRemember(body: Awaited<ReturnType<typeof recalledRemember>>,
  overrides: ChangedClaims = {})
{
  const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
  const claims = { silo: MemoryExample.Silo, requester: ActorId.Alice, assistant: MemoryExample.Assistant,
    computer: MemoryExample.Computer, generation: 1, conversation: MemoryExample.Conversation,
      turn: MemoryExample.Turn,
    thread: DeliveryExample.Thread, operation: MemoryTool.Remember, scopes: [scopeId],
      contentAccess: MemoryExample.Private,
    bodyDigest: parsed.bodyDigest, callId: body.params._meta.callId,
    requestId: MemoryServer.RequestId, contextPosition: 0 };
  const dispatch = await memoryBinding(setup);
  return setup.tokens.memoryContext({ ...claims, dispatch, ...overrides }, Date.now() + MemoryTime.PassMs);
}

/** Exercise the backend with a signed write and a real Recall proof. */
export async function backendRemember(body: Awaited<ReturnType<typeof recalledRemember>>,
  overrides: ChangedClaims = {})
{
  const token = await signedRemember(body, overrides);
  const requestHeaders = { ...rememberHeaders, 'x-memory-context': token };
  const input = { method: 'POST' as const, url: route, headers: requestHeaders, payload: body };
  return app.inject(input);
}

/** Test command recovery after permission checks, outside the MCP proof handler. */
export async function admittedRemember(body: Awaited<ReturnType<typeof recalledRemember>>,
  overrides: ChangedClaims = {})
{
  let statusCode = 200;
  let response: RememberReply;
  try {
    const token = await signedRemember(body, overrides);
    const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
    const context = await verifyMemoryContext(token, setup.identity, parsed);
    const deadline = performance.now() + context.exp * MemoryTime.MillisecondCount - Date.now();
    const rights = await memoryRights(setup.nats.store, setup.binding, context, parsed, deadline);
    const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
      binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
    const agent = { deadline, conversation: context.conversation, turn: context.turn,
      requestId: context.requestId, confirm: rights.confirm, checkAccess: rights.writeAuthority! };
    const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
    const { scopeId: _scope, recallProof: _proof, ...command } = body.params.arguments;
    const receipt = await commandRemember(memory, ActorId.Alice, rights.scope, command, agent);
    response = { result: { structuredContent: receipt } };
  } catch {
    statusCode = 403;
    response = { status: MemoryExample.Refused };
  }
  /** Read the same simulated command reply that was sent to the caller. */
  function json()
  {
    return response;
  }
  return { statusCode, body: JSON.stringify(response), json };
}

/** Start a separate turn and bind the write to its own loaded context. */
export async function preparationTurn(body: Awaited<ReturnType<typeof recalledRemember>>)
{
  const turn = 'preparation-turn';
  const thread = 'preparation-thread';
  await setup.append(MemoryStream.Conversation, 'agent.turn_started', {
    assistantId: MemoryExample.Assistant, conversationId: MemoryExample.Conversation, turnId: turn });
  await setup.append(MemoryStream.Computer, 'computer.turn_started', {
    assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer,
      conversationId: MemoryExample.Conversation,
    turnId: turn, threadId: thread, requesterId: ActorId.Alice, task: MemoryExample.ChatTurn,
    payingGroupId: MemoryExample.PersonalPayer, executionMode: Execution.Restricted });
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  const changedMetadata = { ...metadata, threadId: thread };
  const changedBody = { ...body, params: { ...body.params, _meta: changedMetadata } };
  const overrides = { turn, thread };
  const token = await signedRemember(changedBody, overrides);
  const parsed = parseMemoryRequest(JSON.stringify(changedBody), rememberHeaders);
  const proofContext = await verifyMemoryContext(token, setup.identity, parsed);
  const dependencies = body.params.arguments.dependsOn;
  const proof = recallProof(testAuthConfig().cookieSecret, proofContext, dependencies,
    'preparation-input');
  const argumentsValue = { ...body.params.arguments, recallProof: proof };
  const finalBody = { ...changedBody, params: { ...changedBody.params,
    arguments: argumentsValue } };
  return { body: finalBody, overrides };
}

/** Grant both writers permission and prepare a write with all loaded references. */
export async function loadedWrite(commandId = fullProof)
{
  const body = await recalledRemember(commandId, 'exactly');
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  const dependsOn = [...chat.memoryContext!.references];
  dependsOn.reverse();
  const argumentsValue = { ...body.params.arguments, dependsOn };
  return { ...body, params: { ...body.params, arguments: argumentsValue } };
}

/** Read the first recorded Memory context from the conversation history. */
export async function contextRecord()
{
  const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  const events = chat.memoryContext!.events.values();
  const first = events.next().value!;
  return memoryContextRecordedEventSchema.parse(JSON.parse(first)).data;
}

/** Check a Memory context event before adding it to the temporary event store. */
export async function seedEvidence(data: MemoryContextRecord)
{
  const id = crypto.randomUUID();
  const event = memoryContextRecordedEventSchema.parse({ id, commandId: id,
    type: ContextExample.Recorded, subject: MemoryStream.Conversation, silo: MemoryExample.Silo,
    source: 'opencrane-server', time: new Date().toISOString(),
    principal: { kind: ContextExample.Server, id: MemoryServer.Connection }, correlation: {}, data });
  await setup.nats.seed([event]);
}
