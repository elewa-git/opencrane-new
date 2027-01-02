/** @file Check every fact supporting a Recall page without reading its private text. */

import { z } from 'zod';

import { memoryRevisionIdentitySchema, memoryWrittenDataSchema } from '@opencrane/events-memory-records';
import type { Scope } from '@opencrane/memory/access/types';
import { memorySnapshot } from '@opencrane/memory-history';
import { checkMemoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { memoryKeys, memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { MemoryReadReason, MemoryReadStatus } from '@opencrane/protocol-memory-reads/values';

import type {
  Options, Batch, Fact, Selected, Snapshot, FactRow, LinkRow, LinkParameter,
} from './recall-references.types.ts';

const number = z.coerce.number();
const position = number.int();
const revision = position.positive();
const count = z.int();
const contentStatus = z.enum([
  MemoryReadStatus.Available, MemoryReadReason.Quarantined,
  MemoryReadStatus.Unavailable, RevisionStatus.Erased,
]);
const identifier = memoryRevisionIdentitySchema.shape.memoryId;
const metadata = z.object({
  memory_id: identifier, revision, owner_id: identifier,
  scope_kind: memoryRevisionIdentitySchema.shape.scopeKind,
  expires_at: memoryWrittenDataSchema.shape.expiresAt,
  content_status: contentStatus,
  dependency_count: count.nonnegative(), forgotten: z.boolean(), position: revision,
});
const link = z.object({ memory_id: identifier, revision, dependency_id: identifier,
  dependency_revision: revision });
const batchSize = 64;
const linksPerPage = 256;

/** Load metadata only, including for older facts whose text was quarantined. */
async function readFacts(batch: Batch, ids: string[])
{
  const { options, scope, snapshot, deadline } = batch;
  const result = await options.db.query<FactRow>(`SELECT memory_id, revision, scope_kind, owner_id,
    expires_at, content_status, dependency_count, forgotten, position FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND memory_id=ANY($3::text[])`,
  [options.silo, scope.scopeId, ids], { deadline });
  const facts = new Map<string, Fact>();
  for (const raw of result.rows) {
    const row = metadata.parse(raw);
    if (row.position > snapshot.position || row.owner_id !== scope.ownerId ||
        row.scope_kind !== scope.scopeKind || !ids.includes(row.memory_id)) {
      throw new Error('Inconsistent Memory evidence');
    }
    const identity = { silo: options.silo, ...scope, memoryId: row.memory_id,
      revision: row.revision };
    facts.set(row.memory_id, { identity, expiresAt: row.expires_at, dependencies: [],
      count: row.dependency_count, forgotten: row.forgotten, erased: row.content_status === RevisionStatus.Erased });
  }
  if (facts.size !== ids.length)
    throw new Error('Incomplete Memory evidence');
  return facts;
}

/** Follow links from all revisions. The primary key gives each batch a stable order. */
async function readLinks(batch: Batch, ids: string[], facts: Map<string, Fact>)
{
  const { options, scope, deadline } = batch;
  let after: z.infer<typeof link> | undefined;
  while (true) {
    const values: LinkParameter[] = [options.silo, scope.scopeId, ids, linksPerPage];
    let cursor = '';
    if (after) {
      values.push(after.memory_id, after.revision, after.dependency_id, after.dependency_revision);
      cursor = 'AND (memory_id, revision, dependency_id, dependency_revision) > ($5,$6,$7,$8)';
    }
    const result = await options.db.query<LinkRow>(`SELECT memory_id, revision, dependency_id,
      dependency_revision FROM memory_dependencies WHERE silo=$1 AND scope_id=$2
      AND memory_id=ANY($3::text[]) ${cursor}
      ORDER BY memory_id, revision, dependency_id, dependency_revision LIMIT $4`,
    values, { deadline });
    for (const raw of result.rows) {
      const row = link.parse(raw);
      const fact = facts.get(row.memory_id);
      if (!fact || row.revision > fact.identity.revision || fact.dependencies.length >= fact.count) {
        throw new Error('Inconsistent Memory links');
      }
      const dependency = { scopeId: scope.scopeId, memoryId: row.dependency_id,
        revision: row.dependency_revision };
      fact.dependencies.push(dependency);
      after = row;
    }
    if (result.rows.length < linksPerPage)
      return;
  }
}

/** Collect each supporting fact once. Leave cycle and key checks to the shared validator. */
async function supportingFacts(batch: Batch, selected: Selected[])
{
  const pending = new Set<string>();
  for (const fact of selected) {
    if (!('reason' in fact))
      pending.add(fact.memoryId);
  }
  const loaded = new Map<string, Fact>();
  while (pending.size > 0) {
    const ids: string[] = [];
    for (const id of pending) {
      ids.push(id);
      if (ids.length === batchSize)
        break;
    }
    const facts = await readFacts(batch, ids);
    await readLinks(batch, ids, facts);
    for (const [id, fact] of facts) {
      if (fact.dependencies.length !== fact.count)
        throw new Error('Incomplete Memory links');
      loaded.set(id, fact);
      pending.delete(id);
      for (const dependency of fact.dependencies) {
        if (!loaded.has(dependency.memoryId))
          pending.add(dependency.memoryId);
      }
    }
  }
  return loaded;
}

/** Prepare just this page before signing. A write or rebuild during any batch invalidates it. */
export async function recallReferences(options: Options, scope: Scope, snapshot: Snapshot,
  selected: Selected[], deadline: number)
{
  if (!options.keyDirectory ||
      scope.scopeId !== memoryScopeId(options.silo, scope.scopeKind, scope.ownerId)) {
    throw new Error('Memory scope unavailable');
  }
  const batch = { options, scope, snapshot, deadline };
  const facts = await supportingFacts(batch, selected);
  const current = await memorySnapshot(options, scope, deadline);
  if (current.position !== snapshot.position || current.generation !== snapshot.generation) {
    throw new Error('Memory changed during preparation');
  }
  /** Never substitute a current revision for a reference to an older one. */
  function lookup(id: string)
  {
    const fact = facts.get(id);
    // A withdrawn source hides its copies. Only the direct target was itself forgotten.
    if (fact?.forgotten)
      return RevisionStatus.Erased;
    if (fact?.erased)
      return undefined;
    return fact;
  }
  return checkMemoryReferences(lookup, scope.scopeId, memoryKeys(options.keyDirectory));
}
