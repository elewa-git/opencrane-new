/** @file Replace one reviewed Memory revision while keeping its sources and access deadline. */

import { isDeepStrictEqual } from 'node:util';

import { authorityFence } from '@opencrane/authz-checks/authority';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { AppendResult, StoredEvent } from '@opencrane/event-store/contract';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { PrincipalKind as Principal } from '@opencrane/events-envelope';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { MemoryChangeEventType, MemoryCorrectionReason } from '@opencrane/events-memory-changes';
import { memoryCorrectedEventSchema, memoryValueEventSchema } from '@opencrane/events-memory-records';
import { memoryAccessChecks, resolveScope, scopeAccess, MemoryRefused } from '@opencrane/memory';
import { confirmChange, changeRefused } from '@opencrane/memory-change-access/change-authority';
import type { AgentChange } from '@opencrane/memory-change-access/change-authority.types';
import {
  commandReference, commandHistory,
} from '@opencrane/memory-command-recovery/command-history';
import { JournalStage } from '@opencrane/memory-command-recovery/command-history.types';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { MemoryConflict } from '@opencrane/memory-history';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { acquireMemoryWrite, MemoryBusy } from '@opencrane/memory-write-admission/admission';
import {
  readChangeTarget, readCommandBody,
} from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { ScopePurpose } from '@opencrane/memory/permissions';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import {
  memoryKeys, memoryIdentity, memoryStoragePlaceholder,
} from '@opencrane/projections-memory-key-custody';
import {
  memoryAgentCorrectionCommandSchema, memoryCorrectionCommandSchema,
} from '@opencrane/protocol-memory-changes/correct';
import type {
  MemoryChangeTarget, MemoryCorrectionCommand as Input,
} from '@opencrane/protocol-memory-changes/types';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import {
  MemoryChangeOperation, MemoryChangeOutcome,
} from '@opencrane/protocol-memory-receipts/values';

import { commandHistoryMs, commandLockMs, custodyUnavailable } from './commands.types.ts';
import type {
  ChangeAttempt, ChangeAudience, ChangeHistory,
  CorrectionHistory, ExpectedCorrection, JournalEntry, VersionedFact,
} from './commands.types.ts';
import { changeReceipt } from './forget.ts';

/** Share a reservation across attempts to change this specific fact. */
function factReservation(options: MemoryOptions, scopeId: string, requester: string, memoryId: string)
{
  const reference = commandReference(options.silo, scopeId, requester, memoryId);
  return commandJournal(options.keyDirectory!, `fact-${reference}`);
}

/** Find the latest revision of this fact for the requested owner and scope. */
function targetValue(rows: StoredEvent[], scope: Scope, memoryId: string)
{
  let latest: VersionedFact | undefined;
  for (const row of rows) {
    if (row.event.type !== MemoryChangeEventType.Written &&
      row.event.type !== MemoryChangeEventType.Corrected) {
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
function originalReceipt(row: StoredEvent, rows: StoredEvent[], expected: ExpectedCorrection,
  directory: string, audience: ChangeAudience)
{
  const { input, memoryId, dependsOn } = expected;
  if (row.event.type !== MemoryChangeEventType.Corrected) {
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
  if ('contentStatus' in receipt && receipt.contentStatus === RevisionStatus.Current) {
    const keys = memoryKeys(directory);
    const identity = memoryIdentity(saved)!;
    if (keys.decrypt(identity, data) !== input.text || data.kind !== input.kind ||
      data.pinned !== input.pinned || data.expiresAt !== input.expiresAt ||
      (dependsOn && !isDeepStrictEqual(data.dependsOn, dependsOn))) {
      throw new MemoryConflict();
    }
  }
  return receipt;
}

/** Check scope access before looking for the fact in the read table. */
async function correctionTarget(options: MemoryOptions, requester: string,
  params: MemoryInput<MemoryChangeTarget>, agent?: AgentChange)
{
  const target = readChangeTarget(params);
  const scope = await resolveScope(options, requester, target.scopeId);
  if (agent && (scope.scopeKind !== MemoryScopeKind.Person || scope.ownerId !== requester)) {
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
  params: MemoryInput<MemoryChangeTarget>, raw: MemoryInput<Input>, agent?: AgentChange)
{
  const { scope, memoryId } = await correctionTarget(options, requester, params, agent);
  const validator = agent ? memoryAgentCorrectionCommandSchema : memoryCorrectionCommandSchema;
  const input = readCommandBody(raw, validator);
  const principalKind = agent ? Principal.Agent : Principal.Human;
  if (!options.keyDirectory || !options.db.lock) {
    throw new Error(custodyUnavailable);
  }
  const keys = memoryKeys(options.keyDirectory);
  const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
  const state = await commandHistory(options, lookup, agent?.checkAccess.deadline, agent?.rows);
  const previous = targetValue(state.rows, scope, memoryId);
  if (!state.original) {
    const references = memoryReferences(state.rows, options.silo, scope.scopeId, keys);
    if (previous.revision !== input.expectedRevision ||
      references.current(previous) !== RevisionStatus.Current) {
      throw new MemoryConflict();
    }
  }
  // Keep the signed access check and its original deadline for agent writes.
  const fresh = agent?.checkAccess ?? await humanAuthority(options, requester, scope);
  await fresh();
  const reference = commandReference(options.silo, scope.scopeId, requester, input.commandId,
    principalKind);
  /** Run the change only while the command and fact locks are both held. */
  async function execute()
  {
    const attempt = { requester, scope, reference, principalKind, fresh, agent };
    return correctLocked(options, input, state, previous, attempt);
  }
  /** Keep other commands from changing this fact while checking the revision. */
  async function lockFact()
  {
    return options.db.lock!(`memory-fact:${options.silo}:${scope.scopeId}:${memoryId}`,
      execute, { timeoutMs: commandLockMs });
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
    return await options.db.lock(`memory-command:${reference}`, lockFact, { timeoutMs: commandLockMs });
  } finally {
    release();
  }
}

/** Check membership and scope rights again within the same access deadline. */
async function humanAuthority(options: MemoryOptions, requester: string, scope: Scope)
{
  const fresh = await authorityFence(options.store, performance.now(), [`member-${requester}`]);
  const checks = memoryAccessChecks(options, requester, fresh);
  await readActiveMember(options.store, options.binding, requester, GranteeKind.Member, checks.applied);
  const access = await scopeAccess(options, requester, scope, ScopePurpose.DescribeRights, checks);
  if (!access.canCorrect) {
    throw new MemoryRefused();
  }
  return fresh;
}

/** Keep the fact reserved until the earlier correction can no longer be saved. */
function checkReservation(reservation: ReturnType<typeof factReservation>, position: number)
{
  const reserved = reservation.read();
  if (reserved?.stage === JournalStage.AwaitingConfirmation &&
    (reserved.expectedSequence === undefined || position <= reserved.expectedSequence)) {
    // Keep an uncertain slot until saved history makes its delayed append impossible.
    throw new MemoryConflict();
  }
}

/** Recheck the command and revision after waiting for the lock. */
async function correctLocked(options: MemoryOptions, input: Input, state: ChangeHistory,
  previous: VersionedFact, attempt: ChangeAttempt)
{
  const { requester, scope, reference, fresh, agent, principalKind } = attempt;
  const dependencies = agent
    ? memoryAgentCorrectionCommandSchema.parse(input).dependsOn
    : previous.dependsOn;
  const journal = commandJournal(options.keyDirectory!, reference);
  const memoryId = previous.memoryId;
  const reservation = factReservation(options, scope.scopeId, requester, memoryId);
  const audience = { kind: MemoryScopeKind.Person, ownerId: requester };
  const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
  const readDeadline = Math.min(fresh.deadline, performance.now() + commandHistoryMs);
  const current = await commandHistory(options, lookup, readDeadline, state.rows);
  await fresh();
  if (current.original) {
    const expected = { input, memoryId, dependsOn: dependencies };
    const receipt = originalReceipt(
      current.original, current.rows, expected, options.keyDirectory!, audience,
    );
    journal.remove();
    return receipt;
  }
  const { text: _text, ...metadata } = input;
  const inputDigest = sha256HexOfJson({ memoryId, ...metadata });
  const pending = journal.read();
  if (pending) {
    // Recover uncertain agent commands through status, without accepting another replacement.
    if (agent || pending.operation !== MemoryChangeOperation.Correct ||
      pending.inputDigest !== inputDigest || pending.stage === JournalStage.Failed) {
      throw new MemoryConflict();
    }
    return { outcome: MemoryChangeOutcome.Unconfirmed };
  }
  const expectedSequence = state.rows.at(-1)?.sequence ?? 0;
  const position = current.rows.at(-1)?.sequence ?? 0;
  if (position !== expectedSequence) {
    throw new MemoryConflict();
  }
  checkReservation(reservation, position);
  const identity = { silo: options.silo, ...scope, memoryId, revision: input.expectedRevision + 1 };
  const entry = { operation: MemoryChangeOperation.Correct, identity, requester, principalKind,
    commandId: input.commandId, inputDigest, expectedSequence, stage: JournalStage.Prepared,
    appendUntil: Date.now() + Math.max(0, fresh.deadline - performance.now()) };
  const replacement = { ...previous, dependsOn: dependencies };
  const history = { previous: replacement, rows: current.rows };
  return appendCorrection(options, input, entry, history, attempt);
}

/** Check the replacement event with room for the encrypted text before writing a key. */
function correctionEvent(options: MemoryOptions, input: Input,
  entry: JournalEntry, previous: VersionedFact, agent?: AgentChange)
{
  const { identity, requester } = entry;
  const { scopeId, memoryId } = identity;
  const reference = commandReference(options.silo, scopeId, requester, input.commandId,
    entry.principalKind);
  const placeholder = memoryStoragePlaceholder(input.text);
  const reason = agent ? MemoryCorrectionReason.Contradiction : MemoryCorrectionReason.Human;
  const data = { ...previous, revision: identity.revision,
    expectedRevision: input.expectedRevision, supersedes: { memoryId, revision: input.expectedRevision },
    reason, kind: input.kind, pinned: input.pinned,
    expiresAt: input.expiresAt, ...placeholder };
  let correlation = {};
  if (agent) {
    correlation = { conversation: agent.conversation, turn: agent.turn, request: agent.requestId };
  }
  const proposed = serverEvent({ id: reference, commandId: input.commandId, silo: options.silo,
    subject: `scope-${scopeId}`, type: MemoryChangeEventType.Corrected,
    principal: { kind: entry.principalKind, id: requester },
    correlation, data });
  return memoryCorrectedEventSchema.parse(proposed);
}

/** Retain the original sources and save the new revision only while access still holds. */
async function appendCorrection(options: MemoryOptions, input: Input, entry: JournalEntry,
  history: CorrectionHistory, attempt: ChangeAttempt)
{
  const { previous, rows } = history;
  const { fresh, agent } = attempt;
  const { identity, requester, expectedSequence } = entry;
  const { scopeId, memoryId } = identity;
  const event = correctionEvent(options, input, entry, previous, agent);
  const journal = commandJournal(options.keyDirectory!, event.id);
  const reservation = factReservation(options, scopeId, requester, memoryId);
  const keys = memoryKeys(options.keyDirectory!);
  const audience = { kind: MemoryScopeKind.Person, ownerId: requester };
  journal.save(entry);
  reservation.save(entry);
  // Keep this candidate after a refused attempt. Deleting it would also destroy a concurrent save.
  keys.discardUnpublished(identity);
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, input.text);
  event.data = { ...event.data, ...encrypted };
  await confirmChange(options, requester, fresh, agent);
  /** Confirm the requester still has permission at the point of append. */
  async function checkAccess()
  {
    // Check expiry and custody again after the store prepares publication.
    await confirmChange(options, requester, fresh, agent);
    const references = memoryReferences(rows, options.silo, scopeId, keys);
    const loaded = [...previous.dependsOn, previous];
    for (const reference of loaded) {
      if (references.current(reference) !== RevisionStatus.Current) {
        throw new MemoryRefused();
      }
    }
    // Refuse replacements that would invalidate their own loaded dependencies.
    const proposed = { event, sequence: expectedSequence! + 1 };
    const nextReferences = memoryReferences([...rows, proposed], options.silo, scopeId, keys);
    if (nextReferences.current(identity) !== RevisionStatus.Current) {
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
    return { outcome: MemoryChangeOutcome.Unconfirmed };
  }
  if (result.status === AppendStatus.Unavailable) {
    if (agent && result.cause instanceof Error && changeRefused(result.cause)) {
      throw result.cause;
    }
    return { outcome: MemoryChangeOutcome.Unconfirmed };
  }
  if (result.status === AppendStatus.Appended) {
    journal.remove();
    reservation.remove();
    const saved = { event, sequence: result.sequence };
    return changeReceipt(saved, [...rows, saved], audience, options.keyDirectory);
  }
  const lookup = { scopeId, requester, commandId: input.commandId, principalKind: entry.principalKind };
  const readDeadline = Math.min(fresh.deadline, performance.now() + commandHistoryMs);
  const reconciled = await commandHistory(options, lookup, readDeadline, rows);
  if (reconciled.original) {
    const expected = { input, memoryId, dependsOn: previous.dependsOn };
    return originalReceipt(
      reconciled.original, reconciled.rows, expected, options.keyDirectory!, audience,
    );
  }
  const failed = { ...entry, stage: JournalStage.Failed };
  journal.save(failed);
  reservation.save(failed);
  throw new MemoryConflict();
}
