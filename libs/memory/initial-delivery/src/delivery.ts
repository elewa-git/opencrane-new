/** @file Record one checked private input and hand its text to the same turn at most once. */

import { randomUUID } from 'node:crypto';

import { z } from 'zod';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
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
import { memorySnapshot } from '@opencrane/memory-history';
import { InitialStage, MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import {
  logInitialMemoryRefusal, measureMemoryOperation,
} from '@opencrane/memory-operations/operations';
import type { ThreadIdentity as InitialIdentity } from '@opencrane/memory-tools/tool-context.types';
import { memoryReadPermission } from '@opencrane/tools-mcp-policy';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import { initialMemoryAccess, refuseInitialMemory } from './access.ts';
import { disabledDispatch, initialMemoryStepMs } from './delivery-policy.ts';
import type { InitialConsumer, InitialSelection } from './initial.types.ts';
import { turnMemoryPreview } from './preview.ts';
import { appendInitialRecord } from './record-delivery.procedure-step.ts';
import { confirmInitialRelease } from './release-checks.procedure-step.ts';

const serverId = 'server';
const context = z.string();
const sessionSchema = z.object({ contextKind: context.optional() });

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
