/** @file Record one checked private input and hand its text to the same turn at most once. */

import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import {
  type InitialMemoryReadStart, decisionAuthorityFence, MemoryAccessWindow,
} from '@opencrane/authz-checks/authority';
import { confirmCatalogueRenewal } from '@opencrane/authz-grants/catalogue-renewal';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { PrincipalKind } from '@opencrane/events-envelope';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import {
  MemoryContextAction, MemoryContextEventType, MemoryContextReason, MemoryDelivery,
} from '@opencrane/events-memory-context/values';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { personalMemoryReadiness } from '@opencrane/isolation-workloads-readiness';
import { scopeFor } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { memoryHistory } from '@opencrane/memory/access-history';
import { memorySnapshot } from '@opencrane/memory-history';
import { InitialStage, MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import {
  logInitialMemoryRefusal, measureMemoryOperation,
} from '@opencrane/memory-operations/operations';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import {
  eventOnly, RevisionStatus,
} from '@opencrane/memory-recorded-facts/memory-lineage.types';
import type { ThreadIdentity as InitialIdentity } from '@opencrane/memory-tools/tool-context.types';
import {
  approvalActivity,
  changesDecisionActivity,
  confirmDecisionAccess,
} from '@opencrane/models-decisions-activity';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { memoryReadPermission } from '@opencrane/tools-mcp-policy';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import { initialMemoryAccess, refuseInitialMemory } from './access.ts';
import {
  deliverySubjects, disabledDispatch, initialMemoryStepMs, memoryCatalogue,
} from './delivery-policy.ts';
import type {
  InitialConsumer, InitialRecord, InitialSelection, ReleaseCheckpoint,
} from './initial.types.ts';
import { turnMemoryPreview } from './preview.ts';

const serverId = 'server';
const context = z.string();
const sessionSchema = z.object({ contextKind: context.optional() });

/** Check that the private directory still belongs to the same deployment. */
async function requirePrivateKeys(options: MemoryOptions, directoryId: string)
{
  const current = await personalMemoryReadiness(options.keyDirectory);
  if (current.directoryId !== directoryId) {
    throw new LoadedMemoryRefused();
  }
  return current.confirm;
}

/** Keep the actor and stream consistent for preparation and loading. */
function recordEvent(silo: string, data: MemoryContextRecord)
{
  const id = randomUUID();
  const subject = `conversation-${data.conversationId}`;
  const principal = { kind: PrincipalKind.System, id: serverId } as const;
  const input = serverEvent({
    id, commandId: id, silo, subject, type: MemoryContextEventType.Recorded, principal, data,
  });
  return memoryContextRecordedEventSchema.parse(input);
}

/** Keep the text in this live preparation. A replay cannot recreate the original consumer. */
export async function prepareInitialMemory(options: MemoryOptions, identity: InitialIdentity)
{
  // A JavaScript caller can still send extra evidence. Only the package can prove readiness.
  const suppliedEvidence = arguments.length > 2;

  /** Measure the whole preparation, including refusals. */
  function prepare()
  {
    return prepareInitialSelection(options, identity, suppliedEvidence);
  }
  return measureMemoryOperation(MemoryOperation.InitialPrepare, prepare);
}

/** Save the chosen references before making private input available to the caller. */
async function prepareInitialSelection(
  options: MemoryOptions,
  identity: InitialIdentity,
  suppliedEvidence: boolean,
)
{
  const deadline = performance.now() + initialMemoryStepMs;
  try
  {
    const access = await initialMemoryAccess(options, identity.requester, deadline);
    if (suppliedEvidence)
      throw new LoadedMemoryRefused();
    const measured = await personalMemoryReadiness(options.keyDirectory);
    const keyDirectoryId = measured.directoryId;
    const scope = scopeFor(options.silo, MemoryScopeKind.Person, identity.requester);
    const permission = memoryReadPermission(identity.thread, scope);
    await memoryRights(options.store, options.binding, identity, permission, deadline,
      undefined, undefined, access);
    const assistant = await creationEvent(options.store, options.silo,
      `assistant-${identity.assistant}`, AssistantEventType.Created);
    const personal = z.object({
      kind: z.literal(AssistantKind.Personal),
      ownerId: z.literal(identity.requester),
    });
    personal.parse(assistant.data);
    const created = await creationEvent(options.store, options.silo,
      `conversation-${identity.conversation}`, ConversationEventType.Created);
    const session = sessionSchema.parse(created.data);
    if (session.contextKind === sharedChildContext) {
      throw new LoadedMemoryRefused();
    }
    const original = await readChatFacts(options.store, options.silo,
      identity.conversation, identity.turn);
    if (original.memoryContext) {
      throw new LoadedMemoryRefused();
    }
    const snapshot = await memorySnapshot(options, scope);
    const params = { conversationId: identity.conversation, turnId: identity.turn };
    const preview = await turnMemoryPreview(options, identity.requester, params, access);
    for (const reference of preview.references) {
      if (reference.scopeId !== scope.scopeId) {
        throw new LoadedMemoryRefused();
      }
    }
    const position = { scopeId: scope.scopeId, position: snapshot.position };
    const data: MemoryContextRecord = { conversationId: identity.conversation,
      turnId: identity.turn, requesterId: identity.requester, assistantId: identity.assistant,
      computerId: identity.computer, generation: identity.generation, threadId: identity.thread,
      inputGeneration: randomUUID(), projectionGeneration: snapshot.generation,
      scopePositions: [position], action: MemoryContextAction.Prepared, delivery: null,
      callDigest: null, dispatchDigest: null, additions: [], byteCount: 0, hasOmissions: false,
      reason: MemoryContextReason.None,
    };
    const prepared = recordEvent(options.silo, data);
    const loadedData: MemoryContextRecord = {
      ...data, action: MemoryContextAction.Loaded, delivery: MemoryDelivery.Initial,
      additions: preview.references, byteCount: preview.bytes, hasOmissions: preview.hasOmissions };
    const loaded = recordEvent(options.silo, loadedData);
    const binding = structuredClone(identity);
    const selection = { scope, snapshot, loaded, keyDirectoryId, binding };
    const preparation = { event: prepared };
    await appendInitialRecord(options, selection, preparation, access, deadline);
    const commands = initialCommands(options, selection, prepared.id, preview.block);
    preview.block = '';
    return measureInitialCommands(commands);
  }
  catch (error)
  {
    const refusalError = error instanceof Error ? error : undefined;
    logInitialMemoryRefusal(refusalError, InitialStage.Prepare);
    return refuseInitialMemory(options, identity.requester, deadline, error);
  }
}

/** Keep the prepared input with its original requester and release it only once. */
function initialCommands(options: MemoryOptions, selection: InitialSelection, preparedId: string,
  retainedBlock: string | undefined)
{
  const { binding, loaded } = selection;
  let consumed = false;
  let loadedProved = false;
  let releasing = false;
  /** Record the loaded references before retaining any private text. */
  async function loadOnce()
  {
    const loadDeadline = performance.now() + initialMemoryStepMs;
    try
    {
      if (consumed) {
        throw new LoadedMemoryRefused();
      }
      // Consume before awaiting anything. Unknown saves and lost replies cannot resend.
      consumed = true;
      const loadAccess = await initialMemoryAccess(options, binding.requester, loadDeadline);
      const receipt = { event: loaded, preparedId };
      await appendInitialRecord(options, selection, receipt, loadAccess, loadDeadline);
      loadedProved = true;
      return { status: MemoryContextAction.Loaded, dispatch: disabledDispatch } as const;
    }
    catch (error)
    {
      retainedBlock = undefined;
      const refusalError = error instanceof Error ? error : undefined;
      logInitialMemoryRefusal(refusalError, InitialStage.Load);
      return refuseInitialMemory(options, binding.requester, loadDeadline, error);
    }
  }

  /** Check the prepared grant and revisions again before handing text to the consumer. */
  async function consumeOnce(consumer: InitialConsumer)
  {
    const releaseDeadline = performance.now() + initialMemoryStepMs;
    if (releasing) {
      const refusal = new LoadedMemoryRefused();
      return refuseInitialMemory(options, binding.requester, releaseDeadline, refusal);
    }
    releasing = true;
    /** Pass the private block to the consumer at most once. */
    function release()
    {
      const block = retainedBlock;
      // Consume immediately before handing text over. Lost consumer replies cannot resend.
      retainedBlock = undefined;
      if (block === undefined) {
        throw new LoadedMemoryRefused();
      }
      return consumer(block);
    }
    try
    {
      if (!loadedProved) {
        retainedBlock = undefined;
      }
      if (!loadedProved || retainedBlock === undefined) {
        throw new LoadedMemoryRefused();
      }
      const permissions = await initialMemoryAccess(options, binding.requester, releaseDeadline);
      await confirmInitialRelease(options, selection, permissions, releaseDeadline, release);
    }
    catch (error)
    {
      const refusalError = error instanceof Error ? error : undefined;
      logInitialMemoryRefusal(refusalError, InitialStage.Release);
      return refuseInitialMemory(options, binding.requester, releaseDeadline, error);
    }
    finally
    {
      releasing = false;
    }
  }
  return { load: loadOnce, consume: consumeOnce };
}

/** Include all access and handover checks in the timings of the two commands. */
function measureInitialCommands(commands: ReturnType<typeof initialCommands>)
{
  /** Measure the single attempt to record which revisions the turn received. */
  function load()
  {
    return measureMemoryOperation(MemoryOperation.InitialLoad, commands.load);
  }

  /** Measure the final checks and handover together. */
  function consume(consumer: InitialConsumer)
  {
    /** Keep the final permission check inside the measured release. */
    function release()
    {
      return commands.consume(consumer);
    }
    return measureMemoryOperation(MemoryOperation.InitialRelease, release);
  }

  return { load, consume };
}

/** Check the turn and access again before saving a preparation or a load. */
async function appendInitialRecord(options: MemoryOptions, selection: InitialSelection,
  record: InitialRecord, permissions: Awaited<ReturnType<typeof initialMemoryAccess>>,
  deadline: number)
{
  const { event, preparedId } = record;
  const { binding, scope, snapshot, loaded, keyDirectoryId } = selection;
  await requirePrivateKeys(options, keyDirectoryId);
  // Load conversation and supporting history before starting the short write check.
  const permission = memoryReadPermission(binding.thread, scope);
  const activity = await approvalActivity(options.store, options.silo, binding.assistant,
    binding.conversation, binding.turn, deadline);
  const chat = await readChatFacts(options.store, options.silo, binding.conversation, binding.turn);
  if (chat.conversationClosed || chat.turnEnded) {
    throw new LoadedMemoryRefused();
  }
  if (preparedId === undefined) {
    if (chat.memoryContext) {
      throw new LoadedMemoryRefused();
    }
  } else if (chat.memoryContext?.events.size !== 1 ||
      !chat.memoryContext.events.has(preparedId)) {
    throw new LoadedMemoryRefused();
  }
  const next = foldMemoryContext(chat.memoryContext, event);
  const conversation = [...activity.conversation];
  const pending = { event, sequence: chat.sequence + 1 };
  conversation.push(pending);
  if (event.data.action === MemoryContextAction.Prepared) {
    foldMemoryContext(next, loaded);
    const pendingLoad = { event: loaded, sequence: chat.sequence + 2 };
    conversation.push(pendingLoad);
  }
  const memory = await prepareLoadedMemory(options.store, options.binding, binding,
    conversation, deadline, permissions);
  // Require recall access even when the selected personal block is empty.
  const rights = await memoryRights(options.store, options.binding, binding, permission, deadline,
    undefined, undefined, permissions);
  const subjects = deliverySubjects(binding, scope);
  const authority = await decisionAuthorityFence(options.store, performance.now(), subjects,
    binding.requester, binding.assistant);
  /** Check access within the time left for this operation. */
  function confirmAccess()
  {
    /** Confirm that the same turn can still receive its input. */
    function confirm()
    {
      return confirmDecisionAccess(activity, authority, false);
    }
    return measureMemoryOperation(MemoryOperation.InitialConfirmation, confirm);
  }
  const access = { include: authority.include, head: authority.head, deadline: authority.deadline };
  const fresh = Object.assign(confirmAccess, access);
  /** Confirm that the same turn can still receive its input. */
  async function confirm()
  {
    await permissions.confirm();
    await requirePrivateKeys(options, keyDirectoryId);
    await rights.confirm(fresh.deadline);
    await memory.confirm(fresh);
    const current = await memorySnapshot(options, scope);
    if (current.position !== snapshot.position || current.generation !== snapshot.generation) {
      throw new LoadedMemoryRefused();
    }
    await fresh();
    await permissions.confirm();
    const confirmKeys = await requirePrivateKeys(options, keyDirectoryId);
    // Check access after the key check, then check the private key files without waiting.
    await permissions.confirm();
    await fresh();
    confirmKeys();
  }
  await confirm();
  const now = new Date();
  event.time = now.toISOString();
  const command = { event, expectedSequence: chat.sequence, historyChecked: true as const,
    deadline: fresh.deadline };
  const result = await options.store.append(command);
  if (result.status !== AppendStatus.Appended) {
    throw new LoadedMemoryRefused();
  }
  await confirm();
}

/** Check the saved load, current rights and revisions before passing any text on. */
async function confirmInitialRelease(options: MemoryOptions, selection: InitialSelection,
  permissions: Awaited<ReturnType<typeof initialMemoryAccess>>, deadline: number,
  release: () => void | Promise<void>)
{
  const { binding, scope, loaded, keyDirectoryId } = selection;
  const activity = await approvalActivity(options.store, options.silo, binding.assistant,
    binding.conversation, binding.turn, deadline);
  const chat = await readChatFacts(options.store, options.silo, binding.conversation, binding.turn);
  if (chat.conversationClosed || chat.turnEnded || !chat.memoryContext?.initialLoaded ||
      !chat.memoryContext.events.has(loaded.id)) {
    const cause = new Error('Initial Memory load evidence unavailable');
    throw new LoadedMemoryRefused({ cause });
  }
  const memory = await prepareLoadedMemory(options.store, options.binding, binding,
    activity.conversation, deadline, permissions);
  const permission = memoryReadPermission(binding.thread, scope);
  const watched = new Set([`ownership-${binding.silo}`, `member-${binding.requester}`]);
  /** Track every stream that can invalidate this release. */
  function include(...subjects: string[])
  {
    for (const subject of subjects) {
      watched.add(subject);
    }
  }
  const rights = await memoryRights(options.store, options.binding, binding, permission, deadline,
    include, undefined, permissions);
  const rows = await memoryHistory(options.store, `scope-${scope.scopeId}`, options.silo, deadline);
  // Read stored grants before starting the final delivery check.
  const preparation = await initialReleaseAccess(options, selection, activity, deadline, include);
  await memory.confirm(preparation);
  const fresh = await initialReleaseAccess(options, selection, activity, deadline, include);
  const before = await options.store.head(undefined, fresh.deadline);
  const confirmKeys = await requirePrivateKeys(options, keyDirectoryId);
  await permissions.confirm();
  await rights.confirm(fresh.deadline);
  await memory.confirm(fresh);
  const after = await options.store.head(undefined, fresh.deadline);
  const checkpoint = {
    accessSubjects: watched, scopeRows: rows, from: before, deadline: fresh.deadline,
  };
  const changed = after !== before && await releaseChanges(options, selection, checkpoint);
  if (changed) {
    const cause = new Error('Initial Memory changed during release');
    throw new LoadedMemoryRefused({ cause });
  }
  confirmKeys();
  if (performance.now() >= fresh.deadline) {
    const cause = new Error('Initial Memory release expired');
    throw new LoadedMemoryRefused({ cause });
  }
  // Check expiry synchronously so the final await cannot carry an expired fact into input.
  const references = memoryReferences(rows, options.silo, scope.scopeId, eventOnly);
  for (const reference of loaded.data.additions) {
    if (references.current(reference, Date.now()) !== RevisionStatus.Current) {
      const cause = new Error('Initial Memory reference unavailable');
      throw new LoadedMemoryRefused({ cause });
    }
  }
  try
  {
    await release();
  }
  catch (error)
  {
    throw consumerRefusal(error);
  }
}

/**
 * Preserve the consumer’s rejection as the cause, even when it did not throw an Error.
 * Expose only the fixed refusal message to other services.
 */
function consumerRefusal<Cause>(cause: Cause): LoadedMemoryRefused
{
  const failure = new Error('Initial Memory consumer refused', { cause });
  return new LoadedMemoryRefused({ cause: failure });
}

/** Check the grants that apply to this person, assistant and scope. */
async function initialReleaseAccess(options: MemoryOptions, selection: InitialSelection,
  activity: Awaited<ReturnType<typeof approvalActivity>>, deadline: number,
  include: (...subjects: string[]) => void)
{
  const { binding, scope } = selection;
  const subjects = deliverySubjects(binding, scope);
  const started: InitialMemoryReadStart = {
    kind: MemoryAccessWindow.InitialRead,
    started: performance.now(),
  };
  const authority = await decisionAuthorityFence(options.store, started, subjects,
    binding.requester, binding.assistant, undefined, deadline);
  include(...subjects);
  /** Include the same streams in the access check and the later change check. */
  function includeAccess(...subjects: string[])
  {
    include(...subjects);
    authority.include(...subjects);
  }

  /** Check access within the time left for this operation. */
  function confirmAccess()
  {
    /** Confirm that the same turn can still receive its input. */
    function confirm()
    {
      return confirmDecisionAccess(activity, authority, false, true);
    }
    return measureMemoryOperation(MemoryOperation.InitialConfirmation, confirm);
  }
  const access = { include: includeAccess, head: authority.head, deadline: authority.deadline };
  return Object.assign(confirmAccess, access);
}

/** Check changes since the first read without waiting for unrelated chats. */
async function releaseChanges(options: MemoryOptions, selection: InitialSelection,
  checkpoint: ReleaseCheckpoint)
{
  const { accessSubjects, scopeRows, from, deadline } = checkpoint;
  const { binding, scope } = selection;
  const conversation = `conversation-${binding.conversation}`;
  const computer = `computer-${binding.assistant}`;
  const memory = `scope-${scope.scopeId}`;
  const subjects = [...accessSubjects, conversation, computer, memory];
  /** Keep conversation closures so ending a chat can prevent a release. */
  async function readChanges(subject: string)
  {
    const rows: StoredEvent[] = [];
    const includeCloses = subject === conversation;
    for await (const row of options.store.readStream(subject, from + 1, deadline, includeCloses)) {
      rows.push(row);
    }
    return { subject, rows };
  }
  // Read every event returned by each relevant stream, including changes saved
  // after the global position read. Each stream bounds its own read, so other
  // chats can keep writing without making this validation wait for a quiet store.
  const reads = subjects.map(readChanges);
  const changes = await Promise.all(reads);
  let changed = false;
  for (const change of changes) {
    if (change.subject === memory) {
      scopeRows.push(...change.rows);
      continue;
    }
    const latest = change.rows.at(-1);
    if (change.subject === memoryCatalogue && latest) {
      const through = latest.sequence;
      const position = { silo: options.silo, subject: change.subject, before: from,
        through, deadline };
      await confirmCatalogueRenewal(options.store, position);
      continue;
    }
    for (const row of change.rows) {
      if (change.subject === conversation || change.subject === computer) {
        changed ||= changesDecisionActivity(row.event, binding.turn, false, true);
      } else {
        changed = true;
      }
    }
  }
  return changed;
}
