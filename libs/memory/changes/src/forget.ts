import { memoryForgetCommandSchema } from '@opencrane/protocol-memory-changes/forget';
import type {
  MemoryChangeTarget,
  MemoryForgetCommand as Input,
} from '@opencrane/protocol-memory-changes/types';
import { readChangeTarget, readCommandBody } from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { readActiveMember } from '@opencrane/people/member-authority';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { memoryErasureHistory } from '@opencrane/projections/memory-erasure';
import { memoryIdentity, memoryKeys } from '@opencrane/projections/memory-keys';
import { memoryForgottenEventSchema, memoryCleanupRecordedEventSchema,
  memoryValueEventSchema, memoryCorrectedEventSchema, memoryWrittenEventSchema } from '@opencrane/events/memory';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryAccessChecks, resolveScope, scopeAccess, requireForgetAccess, MemoryRefused }
  from '@opencrane/memory';
import { ScopePurpose } from '@opencrane/memory/permissions';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { MemoryConflict } from '@opencrane/memory-history';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { JournalStage } from '@opencrane/memory-command-recovery/command-history.types';
import { commandReference, commandHistory } from '@opencrane/memory-command-recovery/command-history';
import { acquireMemoryWrite } from '@opencrane/memory-write-admission/admission';
import { confirmChange, changeRefused } from '@opencrane/memory-change-access/change-authority';
import type { AgentChange, WriteAuthority } from '@opencrane/memory-change-access/change-authority.types';

/** Read the saved change and refuse revisions without the required identity fields. */
function changeEvent(row: StoredEvent) {
  const saved = row.event.type === 'memory.corrected'
    ? memoryCorrectedEventSchema.parse(row.event) : memoryForgottenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data)) {
    throw new MemoryConflict();
  }
  return { ...saved, data: saved.data };
}
/** Look for a later cleanup of this exact change in the same scope. */
function cleanupReceipt(saved: ReturnType<typeof changeEvent>, rows: StoredEvent[], sequence: number) {
  const data = saved.data;
  let cleanupStatus = 'pending';
  let forgottenAt: string | undefined;
  for (const record of rows) {
    if (record.sequence <= sequence || record.event.type !== 'memory.cleanup_recorded') {
      continue;
    }
    const cleanup = memoryCleanupRecordedEventSchema.parse(record.event);
    const details = cleanup.data;
    if (cleanup.silo !== saved.silo || cleanup.subject !== saved.subject ||
      details.changeId !== saved.id || details.scopeId !== data.scopeId ||
      details.scopeKind !== data.scopeKind || details.ownerId !== data.ownerId || forgottenAt) {
      continue;
    }
    cleanupStatus = 'unavailable';
    if (details.outcome === 'completed') {
      cleanupStatus = 'forgotten';
      forgottenAt = cleanup.time;
    }
  }
  return { cleanupStatus, forgottenAt };
}
/** Report a correction as current only while its key is available. */
function correctionStatus(saved: ReturnType<typeof changeEvent>, rows: StoredEvent[], directory?: string) {
  const references = memoryReferences(rows, saved.silo, saved.data.scopeId, 'event-only');
  const status = references.current(saved.data);
  if (status !== 'current') {
    return status;
  }
  if (!directory) {
    return 'unavailable';
  }
  const keys = memoryKeys(directory);
  const available = memoryReferences(rows, saved.silo, saved.data.scopeId, keys);
  if (available.current(saved.data) !== 'current') {
    return 'unavailable';
  }
  return 'current';
}
/** Show the accepted revision and any later cleanup without returning fact text. */
export function changeReceipt(row: StoredEvent, rows: StoredEvent[],
  audience: { kind: string; ownerId: string }, directory?: string) {
  const saved = changeEvent(row);
  const data = saved.data;
  const { cleanupStatus, forgottenAt } = cleanupReceipt(saved, rows, row.sequence);
  if (saved.type === 'memory.corrected') {
    const contentStatus = correctionStatus(saved, rows, directory);
    return { operation: 'correct', outcome: 'accepted', changeId: saved.id, memoryId: data.memoryId,
      revision: data.revision, scopeId: data.scopeId, audience, acceptedAt: saved.time,
      contentStatus, cleanupStatus: forgottenAt ? 'completed' : cleanupStatus,
      ...(forgottenAt ? { completedAt: forgottenAt } : {}) };
  }
  return { operation: 'forget', outcome: 'accepted', changeId: saved.id, memoryId: data.memoryId,
    revision: data.revision, scopeId: data.scopeId, audience, acceptedAt: saved.time,
    hidden: true, cleanupStatus, ...(forgottenAt ? { forgottenAt } : {}) };
}
/** Check that a retry refers to the same fact and revision as the saved deletion. */
function originalForget(row: StoredEvent, rows: StoredEvent[], input: Input, memoryId: string,
  audience: { kind: string; ownerId: string }) {
  if (row.event.type !== 'memory.forgotten') {
    throw new MemoryConflict();
  }
  const saved = memoryForgottenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data) || saved.data.memoryId !== memoryId ||
    saved.data.expectedRevision !== input.expectedRevision) {
    throw new MemoryConflict();
  }
  return changeReceipt(row, rows, audience);
}
/** Refuse shared changes to facts that cite private chat messages. */
function requireForgetSources(scope: Scope, saved: ReturnType<typeof memoryValueEventSchema.parse>) {
  if (scope.scopeKind === 'person' || !('schemaVersion' in saved.data)) return;
  for (const source of saved.data.sources) {
    // Keep chat sources out of shared mutations, as for shared remember commands.
    if ('conversationId' in source) throw new MemoryRefused();
  }
}
/** Check the requested revision against the latest visible value for this owner. */
async function requireTarget(rows: StoredEvent[], options: MemoryOptions, scope: Scope,
  memoryId: string, expectedRevision: number) {
  const erasure = await memoryErasureHistory(rows);
  if (erasure.hidden(options.silo, scope.scopeId).has(memoryId)) {
    throw new MemoryConflict();
  }
  let revision = 0;
  for (const row of rows) {
    if (row.event.type !== 'memory.written' && row.event.type !== 'memory.corrected') {
      continue;
    }
    const saved = memoryValueEventSchema.parse(row.event);
    if (saved.type === 'memory.corrected' && saved.data.memoryId === memoryId &&
      !('schemaVersion' in saved.data)) {
      throw new MemoryConflict();
    }
    const identity = memoryIdentity(saved);
    if (identity?.memoryId === memoryId && identity.scopeId === scope.scopeId &&
      identity.ownerId === scope.ownerId && identity.scopeKind === scope.scopeKind) {
      requireForgetSources(scope, saved);
      revision = Math.max(revision, identity.revision);
    }
  }
  if (revision === 0) {
    throw new MemoryRefused();
  }
  if (revision !== expectedRevision) {
    throw new MemoryConflict();
  }
}
/** Verify the exact fact and revision before allowing the caller to forget it. */
export async function forget(options: MemoryOptions, requester: string,
  params: MemoryInput<MemoryChangeTarget>, raw: MemoryInput<Input>, agent?: AgentChange) {
  const target = readChangeTarget(params);
  const scope = await resolveScope(options, requester, target.scopeId);
  if (agent && (scope.scopeKind !== 'person' || scope.ownerId !== requester)) {
    throw new MemoryRefused();
  }
  const principalKind: 'agent' | 'human' = agent ? 'agent' : 'human';
  const initialAccess = await scopeAccess(options, requester, scope, ScopePurpose.DescribeRights);
  requireForgetAccess(initialAccess);
  const { memoryId } = target;
  const input = readCommandBody(raw, memoryForgetCommandSchema);
  // Refuse unknown ids before reading private history. The events still decide the revision.
  const known = await options.db.query(`SELECT memory_id FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND memory_id=$3`, [options.silo, scope.scopeId, memoryId]);
  if (known.rows.length === 0) {
    throw new MemoryRefused();
  }
  const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
  const state = await commandHistory(options, lookup, agent?.checkAccess.deadline, agent?.rows);
  if (!state.original) {
    await requireTarget(state.rows, options, scope, memoryId, input.expectedRevision);
  }
  const fresh = agent?.checkAccess ?? await humanAuthority(options, requester, scope);
  await fresh();
  if (!options.keyDirectory || !options.db.lock) {
    throw new Error('Memory command records unavailable');
  }
  const reference = commandReference(options.silo, scope.scopeId, requester, input.commandId,
    principalKind);
  /** Run the change only while the command and fact locks are both held. */
  async function execute() {
    return forgetLocked(options, requester, scope, memoryId, input, state, fresh, reference,
      initialAccess.audience, agent);
  }
  /** Bound the lock wait by the time left for the original access check. */
  function lockOptions() {
    // Allow slow database replies while keeping the original two-second access limit.
    const remainingMs = Math.max(0, fresh.deadline - performance.now());
    return { timeoutMs: Math.min(1000, remainingMs) };
  }
  /** Keep other commands from changing this fact while checking the revision. */
  async function lockFact() {
    return options.db.lock!(`memory-fact:${options.silo}:${scope.scopeId}:${memoryId}`,
      execute, lockOptions());
  }
  const release = await acquireMemoryWrite(options.silo, requester, scope.scopeId);
  try {
    await fresh();
    return await options.db.lock(`memory-command:${reference}`, lockFact, lockOptions());
  } finally {
    release();
  }
}
/** Check membership and scope rights again within the same access deadline. */
async function humanAuthority(options: MemoryOptions, requester: string, scope: Scope) {
  const fresh = await authorityFence(options.store, performance.now(), [`member-${requester}`]);
  const checks = memoryAccessChecks(options, requester, fresh);
  await readActiveMember(options.store, options.binding, requester, 'member', checks.applied);
  const access = await scopeAccess(options, requester, scope, ScopePurpose.DescribeRights, checks);
  requireForgetAccess(access);
  return fresh;
}
/** Check for a saved receipt again before recording the deletion of this revision. */
async function forgetLocked(options: MemoryOptions, requester: string, scope: Scope,
  memoryId: string, input: Input, state: Awaited<ReturnType<typeof commandHistory>>,
  fresh: WriteAuthority, reference: string,
  audience: { kind: string; ownerId: string }, agent?: AgentChange) {
  const principalKind: 'agent' | 'human' = agent ? 'agent' : 'human';
  const journal = commandJournal(options.keyDirectory!, reference);
  const factReference = commandReference(options.silo, scope.scopeId, requester, memoryId);
  const reservation = commandJournal(options.keyDirectory!, `fact-${factReference}`);
  const metadata = { operation: 'forget', memoryId, ...input };
  const inputDigest = sha256HexOfJson(metadata);
  /** Keep the final history check within the remaining time for an agent request. */
  function historyDeadline() {
    const deadline = performance.now() + 100;
    return agent ? Math.min(fresh.deadline, deadline) : deadline;
  }
  /** Clear the reservation only after matching the saved deletion. */
  function recoveredReceipt(row: StoredEvent, rows: StoredEvent[]) {
    const receipt = originalForget(row, rows, input, memoryId, audience);
    journal.remove();
    // Remove the reservation only after history proves the fact is permanently forgotten.
    reservation.remove();
    return receipt;
  }
  const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
  /** Recover a saved deletion or report a conflict if another change took its place. */
  async function reconcile() {
    const reconciled = await commandHistory(options, lookup, historyDeadline(), state.rows);
    if (reconciled.original) {
      return recoveredReceipt(reconciled.original, reconciled.rows);
    }
    throw new MemoryConflict();
  }
  const current = await commandHistory(options, lookup, historyDeadline(), state.rows);
  await fresh();
  if (current.original) {
    return recoveredReceipt(current.original, current.rows);
  }
  const pending = journal.read();
  if (pending) {
    if (agent || pending.operation !== 'forget' || pending.inputDigest !== inputDigest ||
      pending.stage === JournalStage.Failed) {
      throw new MemoryConflict();
    }
    return { outcome: 'unknown' };
  }
  const expectedSequence = state.rows.at(-1)?.sequence ?? 0;
  const data = { schemaVersion: 1, ...scope, memoryId,
    expectedRevision: input.expectedRevision, revision: input.expectedRevision + 1 };
  let correlation = {};
  if (agent) {
    correlation = { conversation: agent.conversation, turn: agent.turn, request: agent.requestId };
  }
  const proposed = serverEvent({ id: reference, commandId: input.commandId,
    silo: options.silo, subject: `scope-${scope.scopeId}`, type: 'memory.forgotten',
    principal: { kind: principalKind, id: requester }, correlation, data });
  const event = memoryForgottenEventSchema.parse(proposed);
  const identity = { silo: options.silo, ...scope, memoryId, revision: input.expectedRevision };
  const position = await options.store.head(`scope-${scope.scopeId}`, fresh.deadline);
  await fresh();
  if (position !== expectedSequence) {
    return reconcile();
  }
  // Keep uncertain attempts across restart. This record never authorises key recovery or a resend.
  const entry = { operation: 'forget' as const, identity, requester, principalKind,
    commandId: input.commandId, inputDigest, expectedSequence,
    stage: JournalStage.AwaitingConfirmation };
  /** Confirm the requester still has permission at the point of append. */
  async function checkAccess() {
    await confirmChange(options, requester, fresh, agent);
  }
  journal.save(entry);
  const command = { event, expectedSequence, historyChecked: true as const,
    deadline: fresh.deadline, ...(agent ? { checkAccess } : {}) };
  const result = await appendForget(options, command, agent);
  if (result.status === 'unavailable') {
    return { outcome: 'unknown' };
  }
  if (result.status === 'appended') {
    journal.remove();
    reservation.remove();
    const saved = { event, sequence: result.sequence };
    return changeReceipt(saved, [], audience);
  }
  const failed = { ...entry, stage: JournalStage.Failed };
  journal.save(failed);
  return reconcile();
}

/** Preserve a confirmed change of access when the event store cannot append a deletion. */
async function appendForget(options: MemoryOptions,
  command: Parameters<MemoryOptions['store']['append']>[0], agent?: AgentChange) {
  try {
    const result = await options.store.append(command);
    if (result.status === 'unavailable' && agent &&
      result.cause instanceof Error && changeRefused(result.cause)) {
      throw result.cause;
    }
    return result;
  } catch (error) {
    if (agent && error instanceof Error && changeRefused(error)) {
      throw error;
    }
    return { status: 'unavailable' as const };
  }
}

/** Return only the original agent receipt for this personal scope. */
export async function readAgentChange(options: MemoryOptions, requester: string, scope: Scope,
  commandId: string) {
  if (scope.scopeKind !== 'person' || scope.ownerId !== requester) {
    throw new MemoryRefused();
  }
  const lookup = { scopeId: scope.scopeId, requester, commandId, principalKind: 'agent' as const };
  const state = await commandHistory(options, lookup);
  if (state.original?.event.type === 'memory.written') {
    const saved = memoryWrittenEventSchema.parse(state.original.event);
    const data = saved.data;
    if (!('schemaVersion' in data)) {
      throw new MemoryRefused();
    }
    const receipt = { outcome: 'saved', changeId: saved.id, memoryId: data.memoryId,
      revision: data.revision, scopeId: data.scopeId,
      audience: { kind: 'person', ownerId: requester }, savedAt: saved.time };
    if (!options.keyDirectory) {
      throw new MemoryRefused();
    }
    const keys = memoryKeys(options.keyDirectory);
    const references = memoryReferences(state.rows, options.silo, scope.scopeId, keys);
    const contentStatus = references.current(data);
    if (contentStatus !== 'current') {
      return { ...receipt, contentStatus };
    }
    return receipt;
  }
  if (state.original?.event.type !== 'memory.corrected' &&
    state.original?.event.type !== 'memory.forgotten') {
    return { outcome: 'unknown' };
  }
  const audience = { kind: 'person', ownerId: requester };
  return changeReceipt(state.original, state.rows, audience, options.keyDirectory);
}
