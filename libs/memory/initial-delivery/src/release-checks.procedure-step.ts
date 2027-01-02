/** @file Repeat every check just before the prepared text is handed over for the turn. */
import { computerStream } from '@opencrane/events-computers/lifecycle';
import { ChatStream } from '@opencrane/events-conversations/identity';
import { decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import {
  type InitialMemoryReadStart, MemoryAccessWindow,
} from '@opencrane/authz-checks/models/authority-start';
import { confirmCatalogueRenewal } from '@opencrane/authz-grants/catalogue-renewal';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { memoryHistory } from '@opencrane/memory/access-history';
import { MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import { measureMemoryOperation } from '@opencrane/memory-operations/operations';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import {
  eventOnly, RevisionStatus,
} from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { approvalActivity, confirmDecisionAccess } from '@opencrane/models-decisions-activity';
import { changesDecisionActivity } from '@opencrane/models-decisions-activity/activity-changes';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { memoryReadPermission } from '@opencrane/tools-mcp-policy';
import { memoryRights } from '@opencrane/models-decisions-memory/context';

import type { initialMemoryAccess } from './access.ts';
import { deliverySubjects, memoryCatalogue } from './delivery-policy.ts';
import type { InitialSelection, ReleaseCheckpoint } from './initial.types.ts';
import { requirePrivateKeys } from './record-delivery.procedure-step.ts';

/** Check the saved load, current rights and revisions before passing any text on. */
export async function confirmInitialRelease(options: MemoryOptions, selection: InitialSelection,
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
  const conversation = `${ChatStream.Conversation}-${binding.conversation}`;
  const computer = `${computerStream}-${binding.assistant}`;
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
