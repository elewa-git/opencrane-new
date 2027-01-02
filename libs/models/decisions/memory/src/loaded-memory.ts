/**
 * @file Recheck notes that a conversation has already loaded.
 *
 * A turn may hold notes that were changed, forgotten or closed to the member since. Every later
 * call checks them again and stops when one is no longer valid.
 */
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { measureMemoryStep } from '@opencrane/memory-operations/timing';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import type { authorityFence } from '@opencrane/authz-checks/authority';
import type { AuthorityPermissions } from '@opencrane/authz-checks/models/authority-permissions';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import type { MemoryContextState } from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import type { ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';
import { loadedMemoryRights } from './memory-context.ts';
import { prepareMemoryReceipts } from './memory-preparation.ts';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { memoryHistory } from '@opencrane/memory/access-history';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';

type Scope = { scopeId: string; position: number; rows: StoredEvent[] };

/** Refuse changed turn details before relying on any facts already loaded into the conversation. */
function loadedContext(conversation: StoredEvent[], claims: ThreadIdentity) {
  let state: MemoryContextState | undefined;
  for (const row of conversation) {
    if (row.event.type !== 'agent.memory_context_recorded') continue;
    const event = memoryContextRecordedEventSchema.parse(row.event);
    const saved = event.data;
    if (saved.turnId !== claims.turn) continue;
    if (event.silo !== claims.silo || saved.conversationId !== claims.conversation ||
        saved.requesterId !== claims.requester || saved.assistantId !== claims.assistant ||
        saved.computerId !== claims.computer || saved.generation !== claims.generation ||
        saved.threadId !== claims.thread) {
      throw new LoadedMemoryRefused();
    }
    state = foldMemoryContext(state, event);
  }
  if (state?.status === 'invalidated' || state?.status === 'ended') {
    throw new LoadedMemoryRefused();
  }
  return state;
}

/** Add newly saved changes to one set of notes. Return whether there were any. */
async function readChanges(store: EventStore, scope: Scope, deadline: number) {
  const subject = `scope-${scope.scopeId}`;
  const position = await store.head(subject, deadline);
  if (position < scope.position) throw new LoadedMemoryRefused();
  if (position === scope.position) return false;
  for await (const row of store.readStream(subject, scope.position + 1, deadline)) {
    if (row.sequence > position) break;
    scope.rows.push(row);
  }
  if (scope.rows.at(-1)?.sequence !== position) throw new LoadedMemoryRefused();
  scope.position = position;
  return true;
}

/** Bring every loaded set of notes up to date. Return whether any of them changed. */
async function readScopeChanges(store: EventStore, scopes: Iterable<Scope>, deadline: number) {
  let changed = false;
  for (const scope of scopes) {
    const updated = await readChanges(store, scope, deadline);
    changed ||= updated;
  }
  return changed;
}

/** Read one set of notes with the position reached. */
async function savedScope(store: EventStore, silo: string, scopeId: string, deadline: number) {
  const rows = await memoryHistory(store, `scope-${scopeId}`, silo, deadline);
  const position = rows.at(-1)?.sequence ?? 0;
  return { scopeId, position, rows };
}

/** Preserve the original membership refusal. Keep every other cause private. */
function loadedMemoryFailure<Cause>(cause: Cause):
  (Cause & MemberAccessRefused) | LoadedMemoryRefused
{
  if (cause instanceof MemberAccessRefused)
    return cause;
  return new LoadedMemoryRefused({ cause });
}

/** Read scope history before starting the short access check. */
export async function prepareLoadedMemory(store: EventStore, binding: Binding | undefined,
  claims: ThreadIdentity, conversation: StoredEvent[], deadline: number, permissions?: AuthorityPermissions) {
  try {
    const state = loadedContext(conversation, claims);
    const references = state?.references ?? [];
    const scopes = new Map<string, Scope>();
    for (const reference of references) {
      if (scopes.has(reference.scopeId)) continue;
      const scope = await savedScope(store, claims.silo, reference.scopeId, deadline);
      scopes.set(scope.scopeId, scope);
    }
    for (const saved of state?.scopePositions ?? []) {
      const scope = scopes.get(saved.scopeId);
      if (scope && scope.position < saved.position) throw new LoadedMemoryRefused();
    }
    let applied: ((eventId: string) => Promise<boolean>) | undefined;
    if (references.length > 0) {
      if (!binding) throw new LoadedMemoryRefused();
      applied = await prepareMemoryReceipts(store, binding, claims, conversation,
        scopes.keys(), [], deadline);
    }
    let rightsChecked = false;
    /** Validate the loaded facts and access again within the original turn deadline. */
    async function confirm(fresh: Awaited<ReturnType<typeof authorityFence>>,
      recheckRights = false) {
      if (references.length === 0) {
        await fresh();
        return;
      }
      try {
        if (!binding || !applied) throw new LoadedMemoryRefused();
        if (!rightsChecked || recheckRights) {
          for (const scope of scopes.values()) {
            await loadedMemoryRights(store, binding, claims, scope.scopeId, fresh,
              conversation, applied, permissions);
          }
          // Recheck grants when a later credential dispatch starts a new access check.
          rightsChecked = true;
        }
        await readScopeChanges(store, scopes.values(), fresh.deadline);
        let changed: boolean;
        do {
          await fresh();
          // Catch memory changes saved while access was being checked. Recheck access
          // after new scope rows, keeping the original deadline for every attempt.
          changed = await readScopeChanges(store, scopes.values(), fresh.deadline);
        } while (changed);
        // Use each stream's last exact position read as this pass's boundary.
        // Catch access revoked during the last scope read, within the original deadline.
        // Leave memory saved during this final access read for the next confirmation.
        await fresh();
        if (store.clock.now() >= fresh.deadline) throw new LoadedMemoryRefused();
        confirmReferences(scopes.values(), references, claims.silo);
      } catch (error) {
        throw loadedMemoryFailure(error);
      }
    }
    /** Include this check in the turn's Memory timing. */
    function measuredConfirm(fresh: Parameters<typeof confirm>[0], recheckRights = false) {
      const check = confirm.bind(undefined, fresh, recheckRights);
      return measureMemoryStep('loaded_confirmation', check);
    }
    return { confirm: measuredConfirm, loaded: references.length > 0 };
  } catch (error) {
    throw loadedMemoryFailure(error);
  }
}

/** Refuse the call when any loaded note is no longer current. */
function confirmReferences(scopes: Iterable<Scope>,
  references: MemoryContextState['references'], silo: string) {
  const checkedAt = Date.now();
  for (const scope of scopes) {
    const validator = memoryReferences(scope.rows, silo, scope.scopeId, 'event-only', checkedAt);
    for (const reference of references) {
      if (reference.scopeId === scope.scopeId && validator.current(reference) !== 'current') {
        throw new LoadedMemoryRefused();
      }
    }
  }
}
