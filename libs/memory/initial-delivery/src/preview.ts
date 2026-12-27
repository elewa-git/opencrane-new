/** @file Select permitted preferences and pinned facts for the active private turn. */

import type { z } from 'zod';

import { computerSummary } from '@opencrane/auth-computers/summary';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { memoryPolicyServerId } from '@opencrane/events-memory-recall/server';
import { readFacts } from '@opencrane/events-grants/changes';
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantGrantResource, AssistantKind } from '@opencrane/events-agents/kinds';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { MemoryRefused, scopeFor } from '@opencrane/memory';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { permissionUnavailable } from '@opencrane/memory/permissions';
import { memoryHistory } from '@opencrane/memory/access-history';
import { memorySnapshot } from '@opencrane/memory-history';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { memoryReadPermission } from '@opencrane/tools-mcp-policy';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import {
  disabledDispatch, initialMemoryStepMs, memoryCatalogue,
} from './delivery-policy.ts';
import type {
  Candidate, Claims, Permissions, PreviewRecord,
} from './models/preview-candidate.model.ts';
import {
  allowedScope, candidates, changedDuringPreview, keysUnavailable, previewLimits, recordFor,
  renderBlock,
} from './preview-candidates.procedure-step.ts';
import {
  assistantSchema, lifecycleSchema, type previewParams, sessionSchema, startSchema,
} from './preview.schema.ts';

const postToConversation = 'post';
const previewReady = 'preview';

type Params = z.infer<typeof previewParams>;

/** Read the creation event to establish who started the private chat. */
async function recordedSession(options: MemoryOptions, conversationId: string)
{
  const subject = `conversation-${conversationId}`;
  const deadline = performance.now() + initialMemoryStepMs;
  // Refuse unknown and unsuitable chats alike. Let event-store failures remain unavailable.
  for await (const row of options.store.readStream(subject, 1, deadline)) {
    if (row.event.silo !== options.silo || row.event.type !== ConversationEventType.Created) {
      throw new MemoryRefused();
    }
    const session = sessionSchema.safeParse(row.event.data);
    if (!session.success) {
      throw new MemoryRefused();
    }
    return session.data;
  }
  throw new MemoryRefused();
}

/** Match the requester and the open turn to the current computer generation. */
async function recordedTurn(
  options: MemoryOptions, requester: string, params: Params, permissions?: Permissions,
)
{
  const session = await recordedSession(options, params.conversationId);
  if (session.createdBy !== requester) {
    throw new MemoryRefused();
  }
  const auth = permissions ?? memberAuthorisation(options.binding);
  const permission = await auth.conversation(requester, params.conversationId, postToConversation);
  if (permission.status === permissionUnavailable) {
    throw new Error('Conversation access unavailable', { cause: permission.error });
  }
  if (!permission.allowed) {
    throw new MemoryRefused();
  }
  const assistantEvent = await creationEvent(options.store, options.silo,
    `assistant-${session.assistantId}`, AssistantEventType.Created);
  const assistant = assistantSchema.parse(assistantEvent.data);
  /** Select the requested turn and the latest computer status from the summary. */
  function take(summary: ComputerSummary)
  {
    return { turn: summary.turns.get(params.turnId), lifecycle: summary.lifecycle };
  }
  const computer = await readStreamSummary(options.store, options.silo,
    `computer-${session.assistantId}`, computerSummary,
    performance.now() + initialMemoryStepMs, take);
  if (!computer.turn?.firstStart || computer.turn.firstClose) {
    throw new MemoryRefused();
  }
  const start = startSchema.parse(computer.turn.firstStart.event.data);
  const lifecycle = lifecycleSchema.parse(computer.lifecycle?.event.data);
  if (start.requesterId !== requester || start.conversationId !== params.conversationId ||
    computer.lifecycle?.event.type !== computerReady ||
    start.computerId !== lifecycle.computerId) {
    throw new MemoryRefused();
  }
  const claims: Claims = { silo: options.silo, requester, assistant: session.assistantId,
    computer: start.computerId, generation: lifecycle.generation,
    conversation: params.conversationId, turn: params.turnId, thread: start.threadId };
  return { claims, assistant };
}

/** Limit the initial block and confirm access before returning any text. */
export async function turnMemoryPreview(
  options: MemoryOptions, requester: string, params: Params, permissions?: Permissions,
)
{
  const { claims, assistant } = await recordedTurn(options, requester, params, permissions);
  const discovery = memoryReadPermission(claims.thread);
  const base = await memoryRights(options.store, options.binding, claims, discovery,
    performance.now() + initialMemoryStepMs, undefined, undefined, permissions);
  const scopes = [scopeFor(options.silo, MemoryScopeKind.Person, requester)];
  if (assistant.kind === AssistantKind.Team) {
    const groupScope = scopeFor(options.silo, MemoryScopeKind.Group, assistant.ownerId);
    scopes.push(groupScope);
  }
  const notesScope = scopeFor(options.silo, MemoryScopeKind.AssistantNotes, claims.assistant);
  scopes.push(notesScope);
  const { selected, eligible } = await readCandidates(options, claims, scopes, permissions);
  const records: PreviewRecord[] = [];
  const loaded: Candidate[] = [];
  for (const candidate of eligible) {
    if (records.length === previewLimits.references) {
      break;
    }
    const record = recordFor(options, candidate);
    if (!record) {
      continue;
    }
    const nextRecords = [...records, record];
    const next = renderBlock(claims, nextRecords);
    if (Buffer.byteLength(next) > previewLimits.bytes) {
      break;
    }
    records.push(record);
    loaded.push(candidate);
  }
  const toolGrant = grantStream(AssistantGrantResource.ToolServer, memoryPolicyServerId);
  const subjects = [
    `member-${requester}`, `assistant-${claims.assistant}`, memoryCatalogue,
    `ownership-${options.silo}`, toolGrant,
  ];
  if (assistant.kind === AssistantKind.Team) {
    subjects.push(`team-${assistant.ownerId}`);
  }
  for (const { scope } of selected) {
    const subject = grantStream(readFacts, scope.scopeId);
    subjects.push(subject);
  }
  // Start the short access check only after reading chat history and candidate content.
  const fresh = await authorityFence(options.store, performance.now(), subjects);
  for (const { scope, state, rights } of selected) {
    await rights.confirm(fresh.deadline);
    const current = await memorySnapshot(options, scope);
    if (current.position !== state.position || current.generation !== state.generation) {
      throw new Error(changedDuringPreview);
    }
  }
  if (selected.length === 0) {
    await base.confirm(fresh.deadline);
  }
  await fresh();
  // Recheck supporting keys after the last asynchronous access check.
  for (let index = loaded.length - 1; index >= 0; index--) {
    const candidate = loaded[index];
    if (!candidate || !recordFor(options, candidate)) {
      records.splice(index, 1);
      loaded.splice(index, 1);
    }
  }
  const block = renderBlock(claims, records);
  /** Identify the revision used by the preview without copying its text. */
  function reference(record: PreviewRecord)
  {
    return { scopeId: record.scopeId, memoryId: record.memoryId, revision: record.revision };
  }
  return {
    status: previewReady, dispatch: disabledDispatch, block, bytes: Buffer.byteLength(block),
    references: records.map(reference), hasOmissions: loaded.length < eligible.length,
    limits: previewLimits,
  };
}

/** Keep all scopes on the same projection generation and check supporting history. */
async function readCandidates(
  options: MemoryOptions, claims: Claims, scopes: Scope[], permissions?: Permissions,
)
{
  const selected: { scope: Scope; state: Awaited<ReturnType<typeof memorySnapshot>>;
    rights: Awaited<ReturnType<typeof memoryRights>> }[] = [];
  const eligible: Candidate[] = [];
  const now = new Date();
  const asOf = now.toISOString();
  let generation: string | undefined;
  for (const scope of scopes) {
    const rights = await allowedScope(options, claims, scope, permissions);
    if (!rights) {
      continue;
    }
    const state = await memorySnapshot(options, scope);
    if (generation !== undefined && generation !== state.generation) {
      throw new Error('Memory rebuild in progress');
    }
    generation = state.generation;
    if (!options.keyDirectory) {
      throw new Error(keysUnavailable);
    }
    // Read supporting history before the short access check starts.
    const rows = await memoryHistory(options.store, `scope-${scope.scopeId}`, options.silo,
      performance.now() + initialMemoryStepMs);
    const keys = memoryKeys(options.keyDirectory);
    const references = memoryReferences(rows, options.silo, scope.scopeId, keys);
    const selection = { scope, state, rights };
    selected.push(selection);
    const snapshot = { state, asOf, references };
    if (scope.scopeKind === MemoryScopeKind.Person) {
      const preferences = await candidates(options, scope, true, snapshot);
      eligible.push(...preferences);
    }
    const pins = await candidates(options, scope, false, snapshot);
    eligible.push(...pins);
  }
  return { selected, eligible };
}
