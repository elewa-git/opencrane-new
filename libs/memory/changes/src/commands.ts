/** @file Save a fact once and recover its receipt if the requester missed the reply. */

import { z } from 'zod';

import {
  isAuthorityChanged, authorityFence, MemoryAccessWindow,
} from '@opencrane/authz/checks/authority';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { AppendResult, StoredEvent } from '@opencrane/event-store/contract';
import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { PrincipalKind as Principal } from '@opencrane/events-envelope';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { MaintenanceEventType, memoryWrittenEventSchema } from '@opencrane/events/memory';
import { rememberLockWaitMs } from '@opencrane/events/memory-recall';
import {
  memoryAccessChecks, scopeAccess, requireForgetAccess, MemoryRefused,
} from '@opencrane/memory';
import { checkSources } from '@opencrane/memory-change-access/sources';
import {
  commandReference, commandHistory,
} from '@opencrane/memory-command-recovery/command-history';
import {
  JournalStage, type PrincipalKind,
} from '@opencrane/memory-command-recovery/command-history.types';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { limits, MemoryConflict, memorySnapshot } from '@opencrane/memory-history';
import { bindingReceipt } from '@opencrane/memory-maintenance/binding';
import { MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import {
  logCompletedMemoryOperation, measureMemoryOperation,
} from '@opencrane/memory-operations/operations';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { MemoryToolRefused } from '@opencrane/memory-tools/tool-context';
import { MemoryToolRefusal } from '@opencrane/memory-tools/tool-reply';
import { acquireMemoryWrite } from '@opencrane/memory-write-admission/admission';
import { readCommandBody } from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { ScopePurpose } from '@opencrane/memory/permissions';
import { readActiveMember } from '@opencrane/people/member-authority';
import {
  memoryKeys, memoryIdentity, MemoryKeyStatus, memoryStoragePlaceholder,
} from '@opencrane/projections/memory-keys';
import {
  MemoryFactKind, MemoryReadStatus, MemoryScopeKind,
} from '@opencrane/protocol-memory-reads/values';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';
import { commandInput } from '@opencrane/protocol-memory-save';
import type { MemorySaveCommand as Input } from '@opencrane/protocol-memory-save/types';

import { commandHistoryMs, commandLockMs, custodyUnavailable } from './commands.types.ts';
import type { AgentWrite, ChangeAudience, JournalEntry, SaveAttempt } from './commands.types.ts';
import { changeReceipt } from './forget.ts';
import { appendCanStillFinish, definiteFailure, reconcileCommand } from './recovery.ts';

const initialHistoryMs = 10_000;
const scopeDigest = /^[a-f0-9]{64}$/u;
const scopeIdentifier = z.string();
/** Check the scope and command identifiers before looking up a saved Memory change. */
export const changeParams = z.strictObject({
  scopeId: scopeIdentifier.regex(scopeDigest),
  commandId: recordIdSchema,
});

/** Return the saved identity and revision without exposing the text. */
function savedReceipt(row: StoredEvent, audience: ChangeAudience)
{
  const saved = memoryWrittenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data)) {
    throw new MemoryRefused();
  }
  return { outcome: MemoryChangeOutcome.Saved, changeId: saved.id, memoryId: saved.data.memoryId,
    revision: saved.data.revision, scopeId: saved.data.scopeId, audience, savedAt: saved.time };
}

/** Open the saved value to check that a retry carries the same input. */
function originalInput(row: StoredEvent, keys: ReturnType<typeof memoryKeys>)
{
  const saved = memoryWrittenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data)) {
    throw new MemoryConflict();
  }
  const identity = memoryIdentity(saved);
  if (identity === null) {
    return null;
  }
  const text = keys.decrypt(identity, saved.data);
  if (text === null) {
    return null;
  }
  return { commandId: saved.commandId, text, kind: saved.data.kind, pinned: saved.data.pinned,
    expiresAt: saved.data.expiresAt, sources: saved.data.sources, dependsOn: saved.data.dependsOn };
}

/** Check a repeated save against the original before returning its receipt. */
function originalReceipt(row: StoredEvent, keys: ReturnType<typeof memoryKeys>, input: Input,
  rows: StoredEvent[], audience: ChangeAudience)
{
  if (row.event.type !== MemoryChangeEventType.Written) {
    throw new MemoryConflict();
  }
  const receipt = savedReceipt(row, audience);
  const references = memoryReferences(rows, row.event.silo, receipt.scopeId, keys);
  const contentStatus = references.current(receipt);
  if (contentStatus !== RevisionStatus.Current) {
    return { ...receipt, contentStatus };
  }
  const original = originalInput(row, keys);
  if (original === null) {
    return { outcome: MemoryReadStatus.Unavailable, memoryId: receipt.memoryId };
  }
  if (digest(commandInput.parse(original)) !== digest(input)) {
    throw new MemoryConflict();
  }
  return receipt;
}

/** Use the requester as the source when a save supplies none. */
function statementSources(input: Input, requester: string)
{
  if (input.sources.length > 0) {
    return input.sources;
  }
  return [{ memberId: requester, commandId: input.commandId }];
}

/** Require the facts used by an assistant to remain current. */
function checkDependencies(rows: StoredEvent[], scope: Scope, input: Input,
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
function requireAgentPersonScope(scope: Scope, requester: string)
{
  if (scope.scopeKind !== MemoryScopeKind.Person || scope.ownerId !== requester) {
    throw new MemoryToolRefused(MemoryToolRefusal.PersonOnly);
  }
}

/** Reuse prepared rows only for this caller and within the original access deadline. */
async function initialRememberHistory(options: MemoryOptions, requester: string,
  scopeId: string, commandId: string, agent?: AgentWrite)
{
  const rows = agent?.scopeRows ?? [];
  const deadline = agent?.deadline ?? performance.now() + initialHistoryMs;
  let principalKind: PrincipalKind = Principal.Human;
  if (agent) {
    principalKind = Principal.Agent;
  }
  const lookup = { scopeId, requester, commandId, principalKind };
  return commandHistory(options, lookup, deadline, rows);
}

/** Apply the command size limit before adding a default source to a human statement. */
function checkedSave(raw: MemoryInput<Input>, scope: Scope, requester: string,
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

/** Check access and sources before taking a place in the write queue. */
export async function remember(options: MemoryOptions, requester: string, scope: Scope,
  raw: MemoryInput<Input>, agent?: AgentWrite)
{
  let principalKind: PrincipalKind = Principal.Human;
  if (agent) {
    requireAgentPersonScope(scope, requester);
    principalKind = Principal.Agent;
  }
  // Check write permission before inspecting private content or reserving a database client.
  const initialAccess = await scopeAccess(options, requester, scope, ScopePurpose.Write);
  if (!initialAccess.canWrite) {
    throw new MemoryRefused();
  }
  const input = checkedSave(raw, scope, requester, principalKind);
  if (!options.keyDirectory || !options.db.lock) {
    throw new Error(custodyUnavailable);
  }
  const reference = commandReference(options.silo, scope.scopeId, requester, input.commandId,
    principalKind);
  const state = await initialRememberHistory(options, requester, scope.scopeId,
    input.commandId, agent);
  if (!state.original) {
    if (input.expiresAt !== null && Date.parse(input.expiresAt) <= Date.now()) {
      throw new z.ZodError([]);
    }
    await checkSources(options, requester, scope, input.sources, input.commandId);
    const keys = memoryKeys(options.keyDirectory);
    checkDependencies(state.rows, scope, input, keys, options.silo);
  }
  // Finish permission history and OpenFGA checks before taking a database connection.
  const started = performance.now();
  const accessStarted = agent
    ? { kind: MemoryAccessWindow.Remember, started } as const
    : started;
  const fresh = await authorityFence(options.store, accessStarted, [`member-${requester}`],
    agent?.deadline);
  const checks = memoryAccessChecks(options, requester, fresh);
  await readActiveMember(options.store, options.binding, requester, GranteeKind.Member, checks.applied);
  const access = await scopeAccess(options, requester, scope, ScopePurpose.Write, checks);
  if (!access.canWrite) {
    throw new MemoryRefused();
  }
  await fresh();
  let lockStarted = performance.now();
  /** Measure the lock wait separately from the work needed to save the fact. */
  async function execute()
  {
    logCompletedMemoryOperation(MemoryOperation.LockWait, lockStarted);
    const attempt = {
      requester, scope, reference, fresh, audience: access.audience, principalKind, agent,
    };
    return rememberLocked(options, input, state.rows, attempt);
  }
  // Finish permission checks before waiting for a write slot or taking a database client.
  const release = await acquireMemoryWrite(options.silo, requester, scope.scopeId);
  try {
    await fresh();
    /** Wait for this command within the time allowed for the requester. */
    async function lockWrite()
    {
      lockStarted = performance.now();
      let timeoutMs: number = commandLockMs;
      if (agent) {
        timeoutMs = Math.min(rememberLockWaitMs, fresh.deadline - performance.now());
      }
      return options.db.lock!(`memory-command:${reference}`, execute, { timeoutMs });
    }
    return await measureMemoryOperation(MemoryOperation.WriteLock, lockWrite);
  } finally {
    release();
  }
}

/** Check for a competing save while holding the command lock before preparing a new key. */
async function rememberLocked(options: MemoryOptions, input: Input,
  rows: StoredEvent[], attempt: SaveAttempt)
{
  const { requester, scope, reference, fresh, audience, principalKind } = attempt;
  const keys = memoryKeys(options.keyDirectory!);
  const identity = { silo: options.silo, ...scope, memoryId: reference, revision: 1 };
  const journal = commandJournal(options.keyDirectory!, reference);
  /** Limit the read to new events so slow history cannot occupy the shared connection pool. */
  async function readHistory()
  {
    const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
    return commandHistory(options, lookup, performance.now() + commandHistoryMs, rows);
  }
  const state = await measureMemoryOperation(MemoryOperation.CommandHistory, readHistory);
  if (state.original) {
    journal.remove();
    return originalReceipt(state.original, keys, input, state.rows, audience);
  }
  const { text: _text, ...metadata } = input;
  // Leave text out so a forgotten fact cannot be guessed from a saved fingerprint.
  const inputDigest = digest(metadata);
  const pending = journal.read();
  if (pending && pending.inputDigest !== inputDigest) {
    throw new MemoryConflict();
  }
  if (pending) {
    if (!definiteFailure(pending, state.rows)) {
      return { outcome: MemoryChangeOutcome.Unconfirmed, memoryId: reference };
    }
    keys.delete(identity);
    journal.remove();
    return { outcome: MemoryChangeOutcome.Failed, memoryId: reference };
  }
  if (keys.status(identity) === MemoryKeyStatus.Destroyed) {
    return { outcome: MemoryChangeOutcome.Failed, memoryId: reference };
  }
  const entry = { identity, requester, principalKind, commandId: input.commandId, inputDigest,
    appendUntil: Date.now() + Math.max(0, fresh.deadline - performance.now()),
    expectedSequence: rows.at(-1)?.sequence ?? 0,
    stage: JournalStage.Prepared };
  return appendPrepared(options, input, entry, rows, attempt);
}

/** Record the attempt before appending so a lost reply can be checked without a second save. */
async function appendPrepared(options: MemoryOptions, input: Input,
  entry: JournalEntry, rows: StoredEvent[], attempt: SaveAttempt)
{
  const { fresh, audience, agent } = attempt;
  const { identity, requester, principalKind } = entry;
  const reference = identity.memoryId;
  const scope = { scopeId: identity.scopeId, scopeKind: identity.scopeKind, ownerId: identity.ownerId };
  const keys = memoryKeys(options.keyDirectory!);
  const journal = commandJournal(options.keyDirectory!, reference);
  const placeholder = memoryStoragePlaceholder(input.text);
  // Check the full event with an encrypted value of the same size before creating a key.
  const data = { schemaVersion: 1, ...scope, memoryId: reference, revision: 1,
    kind: input.kind, pinned: input.pinned, expiresAt: input.expiresAt,
    sources: input.sources, dependsOn: input.dependsOn, ...placeholder };
  let correlation = {};
  if (agent) {
    correlation = { conversation: agent.conversation, turn: agent.turn, request: agent.requestId };
  }
  const proposed = serverEvent({
    id: reference, commandId: input.commandId,
    silo: options.silo, subject: `scope-${scope.scopeId}`, type: MemoryChangeEventType.Written,
    principal: { kind: principalKind, id: requester }, correlation, data,
  });
  const event = memoryWrittenEventSchema.parse(proposed);
  journal.save(entry);
  try {
    keys.provision(identity);
    const encrypted = keys.encrypt(identity, input.text);
    event.data = { ...data, ...encrypted };
    await fresh();
    // Recheck the original deadline, live turn and watched grants just before saving.
    if (agent)
      await agent.confirm();
    checkDependencies(rows, scope, input, keys, options.silo);
    const pendingAppend = { ...entry, stage: JournalStage.AwaitingConfirmation };
    journal.save(pendingAppend);
    const command = { event, expectedSequence: rows.at(-1)?.sequence ?? 0,
      historyChecked: true as const, deadline: fresh.deadline,
      ...(agent ? { checkAccess: agent.checkAccess } : {}) };
    let result: AppendResult;
    try {
      /** Save the fact only at the expected position in the scope. */
      async function append()
      {
        return options.store.append(command);
      }
      result = await measureMemoryOperation(MemoryOperation.Append, append);
    } catch {
      return { outcome: MemoryChangeOutcome.Unconfirmed, memoryId: reference };
    }
    if (result.status === AppendStatus.Unavailable) {
      if (isAuthorityChanged(result.cause)) {
        throw new MemoryRefused();
      }
      return { outcome: MemoryChangeOutcome.Unconfirmed, memoryId: reference };
    }
    if (result.status === AppendStatus.Appended) {
      journal.remove();
      return savedReceipt({ event, sequence: result.sequence }, audience);
    }
    // Check the original command again before destroying any key after a definite refusal.
    const readDeadline = Math.min(fresh.deadline, performance.now() + commandHistoryMs);
    const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
    const reconciled = await commandHistory(options, lookup, readDeadline, rows);
    if (reconciled.original) {
      journal.remove();
      return originalReceipt(reconciled.original, keys, input, reconciled.rows, audience);
    }
    keys.delete(identity);
    journal.remove();
    if (agent) {
      throw new MemoryRefused();
    }
    return { outcome: MemoryChangeOutcome.Conflict, memoryId: reference };
  } catch (error) {
    if (journal.read()?.stage === JournalStage.Prepared) {
      keys.delete(identity);
      journal.remove();
    }
    throw error;
  }
}

/** A failed Forget attempt reports a conflict. An unconfirmed attempt may still finish. */
function pendingForgetReceipt(stage: JournalStage)
{
  if (stage === JournalStage.Failed) {
    return { outcome: MemoryChangeOutcome.Conflict };
  }
  return { outcome: MemoryChangeOutcome.Unconfirmed };
}

/** Identify the changes that share a receipt for correction or deletion. */
function isMemoryChange(row: StoredEvent | undefined):
  row is StoredEvent & {
    event: { type: typeof MemoryChangeEventType.Forgotten | typeof MemoryChangeEventType.Corrected };
  }
{
  return row?.event.type === MemoryChangeEventType.Forgotten ||
    row?.event.type === MemoryChangeEventType.Corrected;
}

/** Return the original receipt or check an unfinished attempt without repeating the write. */
export async function readCommand(options: MemoryOptions, requester: string, scope: Scope,
  commandId: string, access: Pick<Awaited<ReturnType<typeof scopeAccess>>,
    'audience' | 'canForget'>)
{
  const { audience } = access;
  const lookup = { scopeId: scope.scopeId, requester, commandId };
  const state = await commandHistory(options, lookup);
  if (isMemoryChange(state.original)) {
    requireForgetAccess(access);
    return changeReceipt(state.original, state.rows, audience, options.keyDirectory);
  }
  await memorySnapshot(options, scope);
  if (state.original?.event.type === MaintenanceEventType.Bound) {
    return bindingReceipt(state.original);
  }
  if (!options.keyDirectory) {
    throw new Error(custodyUnavailable);
  }
  const memoryId = commandReference(options.silo, scope.scopeId, requester, commandId);
  const identity = { silo: options.silo, ...scope, memoryId, revision: 1 };
  const journal = commandJournal(options.keyDirectory, memoryId);
  if (!state.original) {
    const entry = journal.read();
    if (entry?.operation) {
      requireForgetAccess(access);
      return pendingForgetReceipt(entry.stage);
    }
    if (entry && !appendCanStillFinish(entry) && options.db.lock) {
      await reconcileCommand(options, memoryId);
    }
    const keys = memoryKeys(options.keyDirectory);
    if (keys.status(identity) === MemoryKeyStatus.Destroyed) {
      return { outcome: MemoryChangeOutcome.Failed, memoryId };
    }
    return { outcome: MemoryChangeOutcome.Unconfirmed };
  }
  journal.remove();
  const keys = memoryKeys(options.keyDirectory);
  const receipt = savedReceipt(state.original, audience);
  const references = memoryReferences(state.rows, options.silo, scope.scopeId, keys);
  const contentStatus = references.current(receipt);
  if (contentStatus !== RevisionStatus.Current) {
    return { ...receipt, contentStatus };
  }
  return receipt;
}
