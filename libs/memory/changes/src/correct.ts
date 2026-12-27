import {
  memoryAgentCorrectionCommandSchema,
  memoryCorrectionCommandSchema,
} from '@opencrane/protocol-memory-changes/correct';
import type {
  MemoryChangeTarget,
  MemoryAgentCorrectionCommand,
  MemoryCorrectionCommand as Input,
} from '@opencrane/protocol-memory-changes/types';
import { readChangeTarget, readCommandBody } from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { readActiveMember } from '@opencrane/people/member-authority';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { memoryKeys, memoryIdentity } from '@opencrane/projections/memory-keys';
import { memoryCorrectedEventSchema, memoryValueEventSchema } from '@opencrane/events/memory';
import type { AppendResult, StoredEvent } from '@opencrane/event-store/contract';
import { memoryAccessChecks, resolveScope, scopeAccess, MemoryRefused } from '@opencrane/memory';
import { ScopePurpose } from '@opencrane/memory/permissions';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { MemoryConflict } from '@opencrane/memory-history';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { JournalStage } from '@opencrane/memory-command-recovery/command-history.types';
import { commandReference, commandHistory } from '@opencrane/memory-command-recovery/command-history';
import { acquireMemoryWrite, MemoryBusy } from '@opencrane/memory-write-admission/admission';
import { changeReceipt } from './forget.ts';
import { confirmChange, changeRefused } from '@opencrane/memory-change-access/change-authority';
import type { AgentChange, WriteAuthority } from '@opencrane/memory-change-access/change-authority.types';

type State = Awaited<ReturnType<typeof commandHistory>>;
type FactData = ReturnType<typeof memoryValueEventSchema.parse>['data'];
type VersionedFact = Extract<FactData, { schemaVersion: 1 }>;

/** Share a reservation across attempts to change this specific fact. */
function factReservation(options: MemoryOptions, scopeId: string, requester: string, memoryId: string) {
  const reference = commandReference(options.silo, scopeId, requester, memoryId);
  return commandJournal(options.keyDirectory!, `fact-${reference}`);
}
/** Find the latest revision of this fact for the requested owner and scope. */
function targetValue(rows: StoredEvent[], scope: Scope, memoryId: string) {
  let latest: VersionedFact | undefined;
  for (const row of rows) {
    if (row.event.type !== 'memory.written' && row.event.type !== 'memory.corrected') {
      continue;
    }
    const saved = memoryValueEventSchema.parse(row.event);
    const data = saved.data;
    if ('schemaVersion' in data && data.memoryId === memoryId && data.scopeId === scope.scopeId &&
      data.ownerId === scope.ownerId && data.scopeKind === scope.scopeKind &&
      (!latest || data.revision > latest.revision)) {
      latest = data;
    }
  }
  if (!latest) {
    throw new MemoryRefused();
  }
  return latest;
}
/** Confirm the saved correction matches the retry before returning its receipt. */
function originalReceipt(row: StoredEvent, rows: StoredEvent[], input: Input, memoryId: string,
  directory: string, audience: { kind: string; ownerId: string },
  dependsOn?: MemoryAgentCorrectionCommand['dependsOn']) {
  if (row.event.type !== 'memory.corrected') {
    throw new MemoryConflict();
  }
  const saved = memoryCorrectedEventSchema.parse(row.event);
  const data = saved.data;
  if (!('schemaVersion' in data) || data.memoryId !== memoryId ||
    data.expectedRevision !== input.expectedRevision) {
    throw new MemoryConflict();
  }
  const receipt = changeReceipt(row, rows, audience, directory);
  // Never open superseded or erased text to compare an already consumed command.
  if ('contentStatus' in receipt && receipt.contentStatus === 'current') {
    const keys = memoryKeys(directory);
    const identity = memoryIdentity(saved)!;
    if (keys.decrypt(identity, data) !== input.text || data.kind !== input.kind ||
      data.pinned !== input.pinned || data.expiresAt !== input.expiresAt ||
      (dependsOn && JSON.stringify(data.dependsOn) !== JSON.stringify(dependsOn))) {
      throw new MemoryConflict();
    }
  }
  return receipt;
}
/** Check scope access before looking for the fact in the read table. */
async function correctionTarget(options: MemoryOptions, requester: string,
  params: MemoryInput<MemoryChangeTarget>, agent?: AgentChange) {
  const target = readChangeTarget(params);
  const scope = await resolveScope(options, requester, target.scopeId);
  if (agent && (scope.scopeKind !== 'person' || scope.ownerId !== requester)) {
    throw new MemoryRefused();
  }
  const access = await scopeAccess(options, requester, scope, ScopePurpose.DescribeRights);
  if (!access.canCorrect) {
    throw new MemoryRefused();
  }
  const { memoryId } = target;
  const known = await options.db.query(`SELECT memory_id FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND memory_id=$3`, [options.silo, scope.scopeId, memoryId]);
  if (known.rows.length === 0) {
    throw new MemoryRefused();
  }
  return { scope, memoryId };
}
/** Check the current revision and access before attempting to replace a fact. */
export async function correct(options: MemoryOptions, requester: string,
  params: MemoryInput<MemoryChangeTarget>, raw: MemoryInput<Input>, agent?: AgentChange) {
  const { scope, memoryId } = await correctionTarget(options, requester, params, agent);
  const validator = agent ? memoryAgentCorrectionCommandSchema : memoryCorrectionCommandSchema;
  const input = readCommandBody(raw, validator);
  const principalKind: 'agent' | 'human' = agent ? 'agent' : 'human';
  if (!options.keyDirectory || !options.db.lock) {
    throw new Error('Memory custody unavailable');
  }
  const keys = memoryKeys(options.keyDirectory);
  const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
  const state = await commandHistory(options, lookup, agent?.checkAccess.deadline, agent?.rows);
  const previous = targetValue(state.rows, scope, memoryId);
  if (!state.original) {
    const references = memoryReferences(state.rows, options.silo, scope.scopeId, keys);
    if (previous.revision !== input.expectedRevision || references.current(previous) !== 'current') {
      throw new MemoryConflict();
    }
  }
  // Keep the signed access check and its original deadline for agent writes.
  const fresh = agent?.checkAccess ?? await humanAuthority(options, requester, scope);
  await fresh();
  const reference = commandReference(options.silo, scope.scopeId, requester, input.commandId,
    principalKind);
  /** Run the change only while the command and fact locks are both held. */
  async function execute() {
    return correctLocked(options, requester, scope, input, reference, state, previous, fresh, agent);
  }
  /** Keep other commands from changing this fact while checking the revision. */
  async function lockFact() {
    return options.db.lock!(`memory-fact:${options.silo}:${scope.scopeId}:${memoryId}`,
      execute, { timeoutMs: 100 });
  }
  let release: Awaited<ReturnType<typeof acquireMemoryWrite>>;
  try {
    release = await acquireMemoryWrite(options.silo, requester, scope.scopeId);
  } catch (error) {
    if (error instanceof MemoryBusy) {
      throw new MemoryConflict();
    }
    throw error;
  }
  try {
    await fresh();
    return await options.db.lock(`memory-command:${reference}`, lockFact, { timeoutMs: 100 });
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
  if (!access.canCorrect) {
    throw new MemoryRefused();
  }
  return fresh;
}
/** Keep the fact reserved until the earlier correction can no longer be saved. */
function checkReservation(reservation: ReturnType<typeof factReservation>, position: number) {
  const reserved = reservation.read();
  if (reserved?.stage === JournalStage.AwaitingConfirmation &&
    (reserved.expectedSequence === undefined || position <= reserved.expectedSequence)) {
    // Keep an uncertain slot until saved history makes its delayed append impossible.
    throw new MemoryConflict();
  }
}
/** Recheck the command and revision after waiting for the lock. */
async function correctLocked(options: MemoryOptions, requester: string, scope: Scope, input: Input,
  reference: string, state: State, previous: ReturnType<typeof targetValue>,
  fresh: WriteAuthority, agent?: AgentChange) {
  const principalKind: 'agent' | 'human' = agent ? 'agent' : 'human';
  const dependencies = agent
    ? memoryAgentCorrectionCommandSchema.parse(input).dependsOn
    : previous.dependsOn;
  const journal = commandJournal(options.keyDirectory!, reference);
  const memoryId = previous.memoryId;
  const reservation = factReservation(options, scope.scopeId, requester, memoryId);
  const audience = { kind: 'person', ownerId: requester };
  const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
  const readDeadline = Math.min(fresh.deadline, performance.now() + 100);
  const current = await commandHistory(options, lookup, readDeadline, state.rows);
  await fresh();
  if (current.original) {
    const receipt = originalReceipt(current.original, current.rows, input, memoryId,
      options.keyDirectory!, audience, dependencies);
    journal.remove();
    return receipt;
  }
  const { text: _text, ...metadata } = input;
  const inputDigest = sha256HexOfJson({ memoryId, ...metadata });
  const pending = journal.read();
  if (pending) {
    // Recover uncertain agent commands through status, without accepting another replacement.
    if (agent || pending.operation !== 'correct' || pending.inputDigest !== inputDigest ||
      pending.stage === JournalStage.Failed) {
      throw new MemoryConflict();
    }
    return { outcome: 'unknown' };
  }
  const expectedSequence = state.rows.at(-1)?.sequence ?? 0;
  const position = current.rows.at(-1)?.sequence ?? 0;
  if (position !== expectedSequence) {
    throw new MemoryConflict();
  }
  checkReservation(reservation, position);
  const identity = { silo: options.silo, ...scope, memoryId, revision: input.expectedRevision + 1 };
  const entry = { operation: 'correct' as const, identity, requester, principalKind,
    commandId: input.commandId, inputDigest, expectedSequence, stage: JournalStage.Prepared,
    appendUntil: Date.now() + Math.max(0, fresh.deadline - performance.now()) };
  const replacement = { ...previous, dependsOn: dependencies };
  return appendCorrection(options, input, entry, replacement, fresh, current.rows, agent);
}
/** Check the replacement event with room for the encrypted text before writing a key. */
function correctionEvent(options: MemoryOptions, input: Input,
  entry: NonNullable<ReturnType<ReturnType<typeof commandJournal>['read']>>,
  previous: ReturnType<typeof targetValue>, agent?: AgentChange) {
  const { identity, requester } = entry;
  const { scopeId, memoryId } = identity;
  const reference = commandReference(options.silo, scopeId, requester, input.commandId,
    entry.principalKind);
  const encryptedSize = Buffer.byteLength(input.text) + 28;
  const encryptedBytes = Buffer.alloc(encryptedSize);
  const placeholder = { ciphertext: encryptedBytes.toString('base64'),
    keyId: `key:${'0'.repeat(64)}` };
  const data = { ...previous, revision: identity.revision,
    expectedRevision: input.expectedRevision, supersedes: { memoryId, revision: input.expectedRevision },
    reason: agent ? 'contradiction' : 'human', kind: input.kind, pinned: input.pinned,
    expiresAt: input.expiresAt, ...placeholder };
  let correlation = {};
  if (agent) {
    correlation = { conversation: agent.conversation, turn: agent.turn, request: agent.requestId };
  }
  const proposed = serverEvent({ id: reference, commandId: input.commandId, silo: options.silo,
    subject: `scope-${scopeId}`, type: 'memory.corrected',
    principal: { kind: entry.principalKind, id: requester },
    correlation, data });
  return memoryCorrectedEventSchema.parse(proposed);
}
/** Retain the original sources and save the new revision only while access still holds. */
async function appendCorrection(options: MemoryOptions, input: Input,
  entry: NonNullable<ReturnType<ReturnType<typeof commandJournal>['read']>>,
  previous: ReturnType<typeof targetValue>, fresh: WriteAuthority,
  rows: StoredEvent[], agent?: AgentChange) {
  const { identity, requester, expectedSequence } = entry;
  const { scopeId, memoryId } = identity;
  const event = correctionEvent(options, input, entry, previous, agent);
  const journal = commandJournal(options.keyDirectory!, event.id);
  const reservation = factReservation(options, scopeId, requester, memoryId);
  const keys = memoryKeys(options.keyDirectory!);
  const audience = { kind: 'person', ownerId: requester };
  journal.save(entry);
  reservation.save(entry);
  // Keep this candidate after a refused attempt. Deleting it would also destroy a concurrent save.
  keys.discardUnpublished(identity);
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, input.text);
  event.data = { ...event.data, ...encrypted };
  await confirmChange(options, requester, fresh, agent);
  /** Confirm the requester still has permission at the point of append. */
  async function checkAccess() {
    // Check expiry and custody again after the store prepares publication.
    await confirmChange(options, requester, fresh, agent);
    const references = memoryReferences(rows, options.silo, scopeId, keys);
    const loaded = [...previous.dependsOn, previous];
    for (const reference of loaded) {
      if (references.current(reference) !== 'current') {
        throw new MemoryRefused();
      }
    }
    // Refuse replacements that would invalidate their own loaded dependencies.
    const proposed = { event, sequence: expectedSequence! + 1 };
    const nextReferences = memoryReferences([...rows, proposed], options.silo, scopeId, keys);
    if (nextReferences.current(identity) !== 'current') {
      throw new MemoryRefused();
    }
  }
  const uncertain = { ...entry, stage: JournalStage.AwaitingConfirmation };
  reservation.save(uncertain);
  journal.save(uncertain);
  const command = { event, expectedSequence: expectedSequence!,
    historyChecked: true as const, deadline: fresh.deadline,
    ...(agent ? { checkAccess } : {}) };
  let result: AppendResult;
  try {
    result = await options.store.append(command);
  } catch (error) {
    if (agent && error instanceof Error && changeRefused(error)) {
      throw error;
    }
    return { outcome: 'unknown' };
  }
  if (result.status === 'unavailable') {
    if (agent && result.cause instanceof Error && changeRefused(result.cause)) {
      throw result.cause;
    }
    return { outcome: 'unknown' };
  }
  if (result.status === 'appended') {
    journal.remove();
    reservation.remove();
    const saved = { event, sequence: result.sequence };
    return changeReceipt(saved, [...rows, saved], audience, options.keyDirectory);
  }
  const lookup = { scopeId, requester, commandId: input.commandId, principalKind: entry.principalKind };
  const readDeadline = Math.min(fresh.deadline, performance.now() + 100);
  const reconciled = await commandHistory(options, lookup, readDeadline, rows);
  if (reconciled.original) {
    return originalReceipt(reconciled.original, reconciled.rows, input, memoryId,
      options.keyDirectory!, audience, previous.dependsOn);
  }
  const failed = { ...entry, stage: JournalStage.Failed };
  journal.save(failed);
  reservation.save(failed);
  throw new MemoryConflict();
}
