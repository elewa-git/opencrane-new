/** @file Check a new fact, its sources and the facts it depends on before it is saved. */
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { PrincipalKind as Principal } from '@opencrane/events-envelope';
import type { PrincipalKind } from '@opencrane/memory-command-recovery/command-history.types';
import { limits } from '@opencrane/memory-history/page-request';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { MemoryToolRefused } from '@opencrane/memory-tools/tool-context';
import { MemoryToolRefusal } from '@opencrane/memory-tools/tool-reply';
import { readCommandBody } from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import type { Scope } from '@opencrane/memory/access/types';
import type { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { MemoryFactKind, MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import { commandInput } from '@opencrane/protocol-memory-save';
import type { MemorySaveCommand as Input } from '@opencrane/protocol-memory-save/types';

/** Use the requester as the source when a save supplies none. */
function statementSources(input: Input, requester: string)
{
  if (input.sources.length > 0) {
    return input.sources;
  }
  return [{ memberId: requester, commandId: input.commandId }];
}

/** Require the facts used by an assistant to remain current. */
export function checkDependencies(rows: StoredEvent[], scope: Scope, input: Input,
  keys: ReturnType<typeof memoryKeys>, silo: string)
{
  if (input.dependsOn.length === 0) {
    return;
  }
  const references = memoryReferences(rows, silo, scope.scopeId, keys);
  const seen = new Map<string, Set<number>>();
  for (const dependency of input.dependsOn) {
    const { memoryId, revision } = dependency;
    const revisions = seen.get(memoryId) ?? new Set<number>();
    if (revisions.has(revision) || references.current(dependency) !== RevisionStatus.Current) {
      throw new MemoryConflict();
    }
    revisions.add(revision);
    seen.set(memoryId, revisions);
  }
}

/** Limit assistant writes to the requesting member’s own scope. */
export function requireAgentPersonScope(scope: Scope, requester: string)
{
  if (scope.scopeKind !== MemoryScopeKind.Person || scope.ownerId !== requester) {
    throw new MemoryToolRefused(MemoryToolRefusal.PersonOnly);
  }
}

/** Apply the command size limit before adding a default source to a human statement. */
export function checkedSave(raw: MemoryInput<Input>, scope: Scope, requester: string,
  principalKind: PrincipalKind): Input
{
  const parsed = readCommandBody(raw, commandInput);
  // The strict save schema preserves every field and value of an accepted HTTP body.
  const content = typeof raw === 'function' ? parsed : raw;
  const bytes = Buffer.byteLength(JSON.stringify(content));
  if (bytes > limits.commandBytes)
    throw new z.ZodError([]);
  if (parsed.kind === MemoryFactKind.Preference && scope.scopeKind !== MemoryScopeKind.Person)
    throw new z.ZodError([]);
  if (principalKind === Principal.Agent)
    return parsed;
  const sources = statementSources(parsed, requester);
  return { ...parsed, sources };
}
