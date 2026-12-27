/** @file Save a preparation or a load after checking the keys, the turn and access once more. */
import { decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { MemoryContextAction } from '@opencrane/events-memory-context/values';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { personalMemoryReadiness } from '@opencrane/isolation-workloads-readiness';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { memorySnapshot } from '@opencrane/memory-history';
import { MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import { measureMemoryOperation } from '@opencrane/memory-operations/operations';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import { approvalActivity, confirmDecisionAccess } from '@opencrane/models-decisions-activity';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { memoryReadPermission } from '@opencrane/tools-mcp-policy';
import { memoryRights } from '@opencrane/models-decisions-memory/context';

import type { initialMemoryAccess } from './access.ts';
import { deliverySubjects } from './delivery-policy.ts';
import type { InitialRecord, InitialSelection } from './initial.types.ts';

/** Check that the private directory still belongs to the same deployment. */
export async function requirePrivateKeys(options: MemoryOptions, directoryId: string)
{
  const current = await personalMemoryReadiness(options.keyDirectory);
  if (current.directoryId !== directoryId) {
    throw new LoadedMemoryRefused();
  }
  return current.confirm;
}

/** Check the turn and access again before saving a preparation or a load. */
export async function appendInitialRecord(options: MemoryOptions, selection: InitialSelection,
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
