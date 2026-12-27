/** @file Check and save Memory commands, then reconcile any writes interrupted by a restart. */

import { commandInput } from '@opencrane/protocol-memory-save';
import type { MemorySaveCommand as Input } from '@opencrane/protocol-memory-save/types';
import { readCommandBody } from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import type { AgentWrite } from './commands.types.ts';
import { rememberLockWaitMs } from '@opencrane/events/memory-recall';
import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { rmSync } from 'node:fs';
import { opendir } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import { z } from 'zod';
import { MemoryToolRefusal } from '@opencrane/memory-tools/tool-reply';
import { MemoryToolRefused } from '@opencrane/memory-tools/tool-context';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { readActiveMember } from '@opencrane/people/member-authority';
import { isAuthorityChanged, authorityFence, MemoryAccessWindow } from '@opencrane/authz/checks/authority';
import { memoryKeys, memoryIdentity } from '@opencrane/projections/memory-keys';
import { memoryWrittenEventSchema } from '@opencrane/events/memory';
import type { AppendResult, StoredEvent } from '@opencrane/event-store/contract';
import { memoryAccessChecks, scopeAccess, requireForgetAccess, MemoryRefused }
  from '@opencrane/memory';
import { ScopePurpose } from '@opencrane/memory/permissions';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { bindingReceipt } from '@opencrane/memory-maintenance/binding';
import { limits, MemoryConflict, memorySnapshot } from '@opencrane/memory-history';
import { checkSources } from '@opencrane/memory-change-access/sources';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { commandReference, commandHistory } from '@opencrane/memory-command-recovery/command-history';
import { JournalStage, type PrincipalKind } from '@opencrane/memory-command-recovery/command-history.types';
import { changeReceipt } from './forget.ts';
import { acquireMemoryWrite } from '@opencrane/memory-write-admission/admission';
import { logCompletedMemoryOperation, measureMemoryOperation } from '@opencrane/memory-operations/operations';

const identifier = recordIdSchema;
/** Check the scope and command identifiers before looking up a saved Memory change. */
export const changeParams = z.strictObject({ scopeId: z.string().regex(/^[a-f0-9]{64}$/u),
  commandId: identifier });

/** Return the saved identity and revision without exposing the text. */
function savedReceipt(row: StoredEvent, audience: { kind: string; ownerId: string }) {
  const saved = memoryWrittenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data)) {
    throw new MemoryRefused();
  }
  return { outcome: 'saved', changeId: saved.id, memoryId: saved.data.memoryId,
    revision: saved.data.revision, scopeId: saved.data.scopeId, audience, savedAt: saved.time };
}
/** Open the saved value to check that a retry carries the same input. */
function originalInput(row: StoredEvent, keys: ReturnType<typeof memoryKeys>) {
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
  rows: StoredEvent[], audience: { kind: string; ownerId: string }) {
  if (row.event.type !== 'memory.written') {
    throw new MemoryConflict();
  }
  const receipt = savedReceipt(row, audience);
  const references = memoryReferences(rows, row.event.silo, receipt.scopeId, keys);
  const contentStatus = references.current(receipt);
  if (contentStatus !== 'current') {
    return { ...receipt, contentStatus };
  }
  const original = originalInput(row, keys);
  if (original === null) {
    return { outcome: 'unavailable', memoryId: receipt.memoryId };
  }
  if (digest(commandInput.parse(original)) !== digest(input)) {
    throw new MemoryConflict();
  }
  return receipt;
}
/** Use the requester as the source when a save supplies none. */
function statementSources(input: Input, requester: string) {
  if (input.sources.length > 0) {
    return input.sources;
  }
  return [{ memberId: requester, commandId: input.commandId }];
}
/** Require the facts used by an assistant to remain current. */
function checkDependencies(rows: StoredEvent[], scope: Scope, input: Input,
  keys: ReturnType<typeof memoryKeys>, silo: string) {
  if (input.dependsOn.length === 0) {
    return;
  }
  const references = memoryReferences(rows, silo, scope.scopeId, keys);
  const seen = new Set<string>();
  for (const dependency of input.dependsOn) {
    const reference = JSON.stringify(dependency);
    if (seen.has(reference) || references.current(dependency) !== 'current') {
      throw new MemoryConflict();
    }
    seen.add(reference);
  }
}

/** Limit assistant writes to the requesting member’s own scope. */
function requireAgentPersonScope(scope: Scope, requester: string) {
  if (scope.scopeKind !== 'person' || scope.ownerId !== requester) {
    throw new MemoryToolRefused(MemoryToolRefusal.PersonOnly);
  }
}

/** Reuse prepared rows only for this caller and within the original access deadline. */
async function initialRememberHistory(options: MemoryOptions, requester: string,
  scopeId: string, commandId: string, agent?: AgentWrite) {
  const rows = agent?.scopeRows ?? [];
  const deadline = agent?.deadline ?? performance.now() + 10_000;
  let principalKind: PrincipalKind = 'human';
  if (agent) {
    principalKind = 'agent';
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
  if (parsed.kind === 'preference' && scope.scopeKind !== 'person')
    throw new z.ZodError([]);
  if (principalKind === 'agent')
    return parsed;
  const sources = statementSources(parsed, requester);
  return { ...parsed, sources };
}

/** Check access and sources before taking a place in the write queue. */
export async function remember(options: MemoryOptions, requester: string, scope: Scope,
  raw: MemoryInput<Input>, agent?: AgentWrite) {
  let principalKind: PrincipalKind = 'human';
  if (agent) {
    requireAgentPersonScope(scope, requester);
    principalKind = 'agent';
  }
  // Check write permission before inspecting private content or reserving a database client.
  const initialAccess = await scopeAccess(options, requester, scope, ScopePurpose.Write);
  if (!initialAccess.canWrite) {
    throw new MemoryRefused();
  }
  const input = checkedSave(raw, scope, requester, principalKind);
  if (!options.keyDirectory || !options.db.lock) {
    throw new Error('Memory custody unavailable');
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
  await readActiveMember(options.store, options.binding, requester, 'member', checks.applied);
  const access = await scopeAccess(options, requester, scope, ScopePurpose.Write, checks);
  if (!access.canWrite) {
    throw new MemoryRefused();
  }
  await fresh();
  let lockStarted = performance.now();
  /** Measure the lock wait separately from the work needed to save the fact. */
  async function execute() {
    logCompletedMemoryOperation('lock_wait', lockStarted);
    return rememberLocked(options, requester, scope, input, reference, state.rows,
      fresh, access.audience, principalKind, agent);
  }
  // Finish permission checks before waiting for a write slot or taking a database client.
  const release = await acquireMemoryWrite(options.silo, requester, scope.scopeId);
  try {
    await fresh();
    /** Wait for this command within the time allowed for the requester. */
    async function lockWrite() {
      lockStarted = performance.now();
      let timeoutMs = 100;
      if (agent) {
        timeoutMs = Math.min(rememberLockWaitMs, fresh.deadline - performance.now());
      }
      return options.db.lock!(`memory-command:${reference}`, execute, { timeoutMs });
    }
    return await measureMemoryOperation('write_lock', lockWrite);
  } finally {
    release();
  }
}
/** Check for a competing save while holding the command lock before preparing a new key. */
async function rememberLocked(options: MemoryOptions, requester: string, scope: Scope,
  input: Input, reference: string, rows: StoredEvent[],
  fresh: Awaited<ReturnType<typeof authorityFence>>, audience: { kind: string; ownerId: string },
  principalKind: PrincipalKind, agent?: AgentWrite) {
  const keys = memoryKeys(options.keyDirectory!);
  const identity = { silo: options.silo, ...scope, memoryId: reference, revision: 1 };
  const journal = commandJournal(options.keyDirectory!, reference);
  /** Limit the read to new events so slow history cannot occupy the shared connection pool. */
  async function readHistory() {
    const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
    return commandHistory(options, lookup, performance.now() + 100, rows);
  }
  const state = await measureMemoryOperation('command_history', readHistory);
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
      return { outcome: 'unknown', memoryId: reference };
    }
    keys.delete(identity);
    journal.remove();
    return { outcome: 'failed', memoryId: reference };
  }
  if (keys.status(identity) === 'destroyed') {
    return { outcome: 'failed', memoryId: reference };
  }
  const entry = { identity, requester, principalKind, commandId: input.commandId, inputDigest,
    appendUntil: Date.now() + Math.max(0, fresh.deadline - performance.now()),
    expectedSequence: rows.at(-1)?.sequence ?? 0,
    stage: JournalStage.Prepared };
  return appendPrepared(options, input, entry, rows, fresh, audience, agent);
}
/** Record the attempt before appending so a lost reply can be checked without a second save. */
async function appendPrepared(options: MemoryOptions, input: Input,
  entry: NonNullable<ReturnType<ReturnType<typeof commandJournal>['read']>>,
  rows: StoredEvent[], fresh: Awaited<ReturnType<typeof authorityFence>>,
  audience: { kind: string; ownerId: string }, agent?: AgentWrite) {
  const { identity, requester, principalKind } = entry;
  const reference = identity.memoryId;
  const scope = { scopeId: identity.scopeId, scopeKind: identity.scopeKind, ownerId: identity.ownerId };
  const keys = memoryKeys(options.keyDirectory!);
  const journal = commandJournal(options.keyDirectory!, reference);
  const encryptedSize = Buffer.byteLength(input.text) + 28;
  const placeholder = { ciphertext: Buffer.alloc(encryptedSize).toString('base64'),
    keyId: `key:${'0'.repeat(64)}` };
  // Check the full event with an encrypted value of the same size before creating a key.
  const data = { schemaVersion: 1, ...scope, memoryId: reference, revision: 1,
    kind: input.kind, pinned: input.pinned, expiresAt: input.expiresAt,
    sources: input.sources, dependsOn: input.dependsOn, ...placeholder };
  let correlation = {};
  if (agent) {
    correlation = { conversation: agent.conversation, turn: agent.turn, request: agent.requestId };
  }
  const event = memoryWrittenEventSchema.parse(serverEvent({ id: reference, commandId: input.commandId,
      silo: options.silo, subject: `scope-${scope.scopeId}`, type: 'memory.written',
      principal: { kind: principalKind, id: requester }, correlation, data }));
  journal.save(entry);
  try {
    keys.provision(identity);
    const encrypted = keys.encrypt(identity, input.text);
    event.data = { ...data, ...encrypted };
    await fresh();
    // Recheck the original deadline, live turn and watched grants just before saving.
    if (agent) await agent.confirm();
    checkDependencies(rows, scope, input, keys, options.silo);
    const pendingAppend = { ...entry, stage: JournalStage.AwaitingConfirmation };
    journal.save(pendingAppend);
    const command = { event, expectedSequence: rows.at(-1)?.sequence ?? 0,
      historyChecked: true as const, deadline: fresh.deadline,
      ...(agent ? { checkAccess: agent.checkAccess } : {}) };
    let result: AppendResult;
    try {
      /** Save the fact only at the expected position in the scope. */
      async function append() {
        return options.store.append(command);
      }
      result = await measureMemoryOperation('append', append);
    } catch {
      return { outcome: 'unknown', memoryId: reference };
    }
    if (result.status === 'unavailable') {
      if (isAuthorityChanged(result.cause)) {
        throw new MemoryRefused();
      }
      return { outcome: 'unknown', memoryId: reference };
    }
    if (result.status === 'appended') {
      journal.remove();
      return savedReceipt({ event, sequence: result.sequence }, audience);
    }
    // Check the original command again before destroying any key after a definite refusal.
    const readDeadline = Math.min(fresh.deadline, performance.now() + 100);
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
    return { outcome: 'conflict', memoryId: reference };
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
    return { outcome: 'conflict' };
  }
  return { outcome: 'unknown' };
}

/** Identify the changes that share a receipt for correction or deletion. */
function isMemoryChange(row: StoredEvent | undefined):
  row is StoredEvent & { event: { type: 'memory.forgotten' | 'memory.corrected' } } {
  return row?.event.type === 'memory.forgotten' || row?.event.type === 'memory.corrected';
}

/** Return the original receipt or check an unfinished attempt without repeating the write. */
export async function readCommand(options: MemoryOptions, requester: string, scope: Scope,
  commandId: string, access: Pick<Awaited<ReturnType<typeof scopeAccess>>,
    'audience' | 'canForget'>) {
  const { audience } = access;
  const lookup = { scopeId: scope.scopeId, requester, commandId };
  const state = await commandHistory(options, lookup);
  if (isMemoryChange(state.original)) {
    requireForgetAccess(access);
    return changeReceipt(state.original, state.rows, audience, options.keyDirectory);
  }
  await memorySnapshot(options, scope);
  if (state.original?.event.type === 'memory.maintenance_bound') {
    return bindingReceipt(state.original);
  }
  if (!options.keyDirectory) {
    throw new Error('Memory custody unavailable');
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
    if (keys.status(identity) === 'destroyed') {
      return { outcome: 'failed', memoryId };
    }
    return { outcome: 'unknown' };
  }
  journal.remove();
  const keys = memoryKeys(options.keyDirectory);
  const receipt = savedReceipt(state.original, audience);
  const references = memoryReferences(state.rows, options.silo, scope.scopeId, keys);
  const contentStatus = references.current(receipt);
  if (contentStatus !== 'current') {
    return { ...receipt, contentStatus };
  }
  return receipt;
}

type JournalEntry = NonNullable<ReturnType<ReturnType<typeof commandJournal>['read']>>;

/** Wait until the original append deadline before checking whether a retry is safe. */
function appendCanStillFinish(entry: JournalEntry)
{
  return entry.stage === JournalStage.AwaitingConfirmation && Date.now() <= entry.appendUntil;
}

/** A later scope event must rule out a delayed append before its key can be removed. */
function definiteFailure(entry: JournalEntry, rows: StoredEvent[])
{
  if (entry.stage !== JournalStage.AwaitingConfirmation) {
    return true;
  }
  if (appendCanStillFinish(entry) || entry.expectedSequence === undefined) {
    return false;
  }
  const latestSequence = rows.at(-1)?.sequence ?? 0;
  return latestSequence > entry.expectedSequence;
}

/** Check saved events before deciding whether it is safe to remove an unfinished key. */
async function reconcileCommand(options: MemoryOptions, reference: string) {
  const journal = commandJournal(options.keyDirectory!, reference);
  const factReservation = reference.startsWith('fact-');
  const entry = journal.read();
  if (!entry) {
    // Keep incomplete fact records when their owner cannot be checked under the fact lock.
    if (factReservation) return;
    /** Remove an unfinished file only while the command still lacks a journal entry. */
    function removeOrphan() {
      if (journal.read() === null) {
        rmSync(`${options.keyDirectory!}/command-${reference}.json-pending`, { force: true });
      }
      return Promise.resolve();
    }
    await options.db.lock!(`memory-command:${reference}`, removeOrphan, { timeoutMs: 100 });
    return;
  }
  if (entry.operation === 'forget' || entry.identity.silo !== options.silo) {
    return;
  }
  const expected = commandReference(options.silo, entry.identity.scopeId,
    entry.requester, entry.commandId, entry.principalKind);
  let expectedRecord = expected;
  if (factReservation && entry.operation === 'correct') {
    const factReference = commandReference(options.silo, entry.identity.scopeId,
      entry.requester, entry.identity.memoryId);
    expectedRecord = `fact-${factReference}`;
  }
  if (reference !== expectedRecord || (!entry.operation && entry.identity.memoryId !== reference)) {
    throw new Error('Invalid memory command record');
  }
  if (!factReservation && appendCanStillFinish(entry)) {
    return;
  }
  const lookup = {
    scopeId: entry.identity.scopeId,
    requester: entry.requester,
    commandId: entry.commandId,
    principalKind: entry.principalKind,
  };
  const state = await commandHistory(options, lookup, performance.now() + 1000);
  /** Check that the journal still describes this attempt before changing any key. */
  function finishRecovery() {
    const current = journal.read();
    // Ignore a read taken while another server was changing this command's record.
    if (current === null || JSON.stringify(current) !== JSON.stringify(entry)) {
      return Promise.resolve();
    }
    if (!state.original) {
      if (!definiteFailure(current, state.rows)) {
        return Promise.resolve();
      }
      if (current.operation === 'correct') {
        memoryKeys(options.keyDirectory!).discardUnpublished(current.identity);
        if (factReservation) {
          journal.remove();
        } else {
          const failure = { ...current, stage: JournalStage.Failed };
          journal.save(failure);
        }
        return Promise.resolve();
      }
      memoryKeys(options.keyDirectory!).delete(current.identity);
    }
    journal.remove();
    return Promise.resolve();
  }
  const { identity, operation } = entry;
  /** Keep recovery and new requests from changing the same command together. */
  async function lockRecovery() {
    if (operation === 'correct') {
      const { silo, scopeId, memoryId } = identity;
      return options.db.lock!(`memory-fact:${silo}:${scopeId}:${memoryId}`,
        finishRecovery, { timeoutMs: 100 });
    }
    return finishRecovery();
  }
  await options.db.lock!(`memory-command:${expected}`, lockRecovery, { timeoutMs: 100 });
}

const activeRecoveries = new Map<string, Promise<void>>();

/** Share one recovery scan across callers using the same private key directory. */
export async function reconcileCommands(options: MemoryOptions) {
  if (!options.keyDirectory || !options.db.lock) {
    return;
  }
  const keyDirectory = options.keyDirectory;
  const active = activeRecoveries.get(keyDirectory);
  if (active) {
    await active;
    return;
  }
  /** Allow a later recovery scan once this one has settled. */
  function finished() {
    activeRecoveries.delete(keyDirectory);
  }
  // Share the scan so startup and another caller cannot time out on each other's locks.
  const recovery = reconcileDirectory(options, keyDirectory).finally(finished);
  activeRecoveries.set(keyDirectory, recovery);
  await recovery;
}

/** Check each unfinished command and leave unreadable records for a later scan. */
async function reconcileDirectory(options: MemoryOptions, keyDirectory: string) {
  const directory = await opendir(keyDirectory);
  let processed = 0;
  for await (const file of directory) {
    const match = /^command-((?:fact-)?[a-f0-9]{64})\.json(?:-pending)?$/u.exec(file.name);
    if (!match) {
      continue;
    }
    const reference = match[1]!;
    try {
      await reconcileCommand(options, reference);
    } catch {
      // Keep the record for a later check. One damaged file or outage must not stop startup.
    }
    if (++processed % 16 === 0) {
      await setImmediate();
    }
  }
}
