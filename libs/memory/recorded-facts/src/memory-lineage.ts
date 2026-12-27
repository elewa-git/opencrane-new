/** @file Check saved revisions and the facts they rely on before an assistant uses them. */
import {
  memoryCorrectedEventSchema,
  memoryForgottenEventSchema,
  memoryWrittenDataSchema,
  memoryWrittenEventSchema,
  memoryValueEventSchema,
} from '@opencrane/events-memory-records';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryIdentity, MemoryKeyStatus } from '@opencrane/projections-memory-key-custody';
import { shouldReplaceMemoryRevision } from '@opencrane/projections-memory-facts/revision';
import type { Reference } from './memory-context-fold.types.ts';
import {
  eventOnly,
  RevisionStatus,
  type Custody,
  type HiddenStatus,
  type Lookup,
  type Status,
  type Write,
} from './memory-lineage.types.ts';

const corrected = memoryCorrectedEventSchema.shape.type.value;
const forgotten = memoryForgottenEventSchema.shape.type.value;
const written = memoryWrittenEventSchema.shape.type.value;
const invalidScopeMessage = 'Invalid memory scope';
const identityFields = { scopeId: true, memoryId: true } as const;
const changeIdentity = memoryWrittenDataSchema.pick(identityFields);
const changeFields = changeIdentity.strip();

/** Apply the same replacement rule as the projection so replay cannot extend expiry. */
function newerWrite(previous: Write | undefined, next: Write)
{
  const previousRevision = previous && 'schemaVersion' in previous.data
    ? previous.data.revision : null;
  const nextRevision = 'schemaVersion' in next.data ? next.data.revision : null;
  return shouldReplaceMemoryRevision(previousRevision, nextRevision);
}

/** Keep a forgotten fact hidden even if an older correction appears later. */
function recordChange(
  event: EventEnvelope,
  scopeId: string,
  hidden: Map<string, HiddenStatus>,
)
{
  const data = changeFields.parse(event.data);
  if (data.scopeId !== scopeId) {
    throw new Error(invalidScopeMessage);
  }
  // Refuse legacy replacements without guessing their owner or revision.
  if (event.type === forgotten) {
    hidden.set(data.memoryId, RevisionStatus.Erased);
  } else if (!hidden.has(data.memoryId)) {
    hidden.set(data.memoryId, RevisionStatus.Superseded);
  }
}

/** Use a correction as a new revision only when it records the replacement. */
function versionedReplacement(event: EventEnvelope)
{
  if (event.type !== corrected) {
    return undefined;
  }
  const saved = memoryValueEventSchema.parse(event);
  if ('schemaVersion' in saved.data) {
    return saved;
  }
  return undefined;
}

/** Keep the latest write and the supporting revisions used by every earlier write. */
function memoryHistory(rows: StoredEvent[], silo: string, scopeId: string)
{
  const latest = new Map<string, Write>();
  const historical = new Map<string, Reference[]>();
  const hidden = new Map<string, HiddenStatus>();
  for (const row of rows) {
    const event = row.event;
    if (!event.type.startsWith('memory.')) {
      continue;
    }
    const checked = parseEventByType(event);
    if (!checked.success || event.silo !== silo || event.subject !== `scope-${scopeId}`) {
      throw new Error('Invalid memory history');
    }
    const replacement = versionedReplacement(event);
    if (event.type === written || replacement) {
      const saved = replacement ?? memoryValueEventSchema.parse(event);
      if (saved.data.scopeId !== scopeId) {
        throw new Error(invalidScopeMessage);
      }
      const previousWrite = latest.get(saved.data.memoryId);
      // Keep the revision chosen by the projection so a repeated write cannot reset expiry.
      if (newerWrite(previousWrite, saved)) {
        latest.set(saved.data.memoryId, saved);
      }
      if ('schemaVersion' in saved.data) {
        const previous = historical.get(saved.data.memoryId) ?? [];
        previous.push(...saved.data.dependsOn);
        historical.set(saved.data.memoryId, previous);
      }
    } else if (event.type === forgotten || event.type === corrected) {
      recordChange(checked.event, scopeId, hidden);
    }
  }
  return { latest, historical, hidden };
}

/** Check one revision and its live key at the time chosen for this delivery. */
function ownStatus(
  lookup: Lookup,
  scopeId: string,
  custody: Custody,
  reference: Reference,
  checkedAt?: number,
)
{
  if (reference.scopeId !== scopeId)
    return RevisionStatus.Invalid;
  const saved = lookup(reference.memoryId);
  if (!saved)
    return RevisionStatus.Invalid;
  if (typeof saved === 'string')
    return saved;
  const identity = saved.identity;
  if (identity.scopeId !== scopeId || identity.memoryId !== reference.memoryId)
    return RevisionStatus.Invalid;
  if (identity.revision !== reference.revision)
    return RevisionStatus.Superseded;
  if (saved.expiresAt !== null && Date.parse(saved.expiresAt) <= (checkedAt ?? Date.now())) {
    return RevisionStatus.Invalid;
  }
  if (custody !== eventOnly) {
    const status = custody.status(identity);
    if (status === MemoryKeyStatus.Missing)
      throw new Error('Memory custody unavailable');
    if (status === MemoryKeyStatus.Destroyed)
      return RevisionStatus.Erased;
  }
  return saved;
}

/** Check saved references without decrypting any fact text. */
export function memoryReferences(
  rows: StoredEvent[],
  silo: string,
  scopeId: string,
  custody: Custody,
  checkedAt?: number,
)
{
  const history = memoryHistory(rows, silo, scopeId);
  /** Decode identities only for the requested fact and its supporting revisions. */
  function lookup(memoryId: string)
  {
    const hidden = history.hidden.get(memoryId);
    if (hidden)
      return hidden;
    const saved = history.latest.get(memoryId);
    if (!saved || !('schemaVersion' in saved.data))
      return undefined;
    const identity = memoryIdentity(saved);
    if (!identity)
      return undefined;
    const dependencies = history.historical.get(memoryId) ?? [];
    return { identity, expiresAt: saved.data.expiresAt, dependencies };
  }
  return checkMemoryReferences(lookup, scopeId, custody, checkedAt);
}

/** Apply the same revision, expiry, key and cycle rules to projected and saved metadata. */
export function checkMemoryReferences(
  lookup: Lookup,
  scopeId: string,
  custody: Custody,
  checkedAt?: number,
)
{
  /** Use a stack so a long chain of supporting facts cannot exhaust the call stack. */
  function current(reference: Reference, at = checkedAt): Status
  {
    const visiting = new Set<string>();
    const complete = new Set<string>();
    const pending = [{ reference, exit: false }];
    while (pending.length > 0) {
      const step = pending.pop()!;
      const id = JSON.stringify([step.reference.scopeId, step.reference.memoryId,
        step.reference.revision]);
      if (step.exit) {
        visiting.delete(id);
        complete.add(id);
        continue;
      }
      if (complete.has(id))
        continue;
      if (visiting.has(id))
        return RevisionStatus.Invalid;
      const saved = ownStatus(lookup, scopeId, custody, step.reference, at);
      if (typeof saved === 'string') {
        if (step.reference === reference)
          return saved;
        return RevisionStatus.Invalid;
      }
      visiting.add(id);
      const finished = { reference: step.reference, exit: true };
      pending.push(finished);
      for (const dependency of saved.dependencies) {
        const next = { reference: dependency, exit: false };
        pending.push(next);
      }
    }
    return RevisionStatus.Current;
  }
  return { current };
}
