/** @file Save a new fact once, even if the requester repeats the command after a lost reply. */

import { z } from 'zod';

import { authorityFence } from '@opencrane/authz-checks/authority';
import { MemoryAccessWindow } from '@opencrane/authz-checks/models/authority-start';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { PrincipalKind as Principal } from '@opencrane/events-envelope';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { memoryWrittenEventSchema } from '@opencrane/events-memory-records';
import { rememberLockWaitMs } from '@opencrane/events-memory-catalogue';
import { memoryAccessChecks, scopeAccess, MemoryRefused } from '@opencrane/memory';
import { checkSources } from '@opencrane/memory-change-access/sources';
import {
  commandReference, commandHistory,
} from '@opencrane/memory-command-recovery/command-history';
import {
  JournalStage, type PrincipalKind,
} from '@opencrane/memory-command-recovery/command-history.types';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import {
  logCompletedMemoryOperation, measureMemoryOperation,
} from '@opencrane/memory-operations/operations';
import { acquireMemoryWrite } from '@opencrane/memory-write-admission/admission';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { ScopePurpose } from '@opencrane/memory/permissions';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import {
  memoryKeys, MemoryKeyStatus, memoryStoragePlaceholder,
} from '@opencrane/projections-memory-key-custody';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';
import type { MemorySaveCommand as Input } from '@opencrane/protocol-memory-save/types';

import { commandHistoryMs, commandLockMs, custodyUnavailable } from './commands.types.ts';
import type { AgentWrite, JournalEntry, SaveAttempt } from './commands.types.ts';
import { definiteFailure } from './recovery.ts';
import { checkDependencies, checkedSave, requireAgentPersonScope } from './save-input.logic.ts';
import { originalReceipt, savedReceipt } from './save-receipt.logic.ts';

const initialHistoryMs = 10_000;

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

/** Repeat the assistant's access check. The store needs only its success or failure. */
function repeatCheck(agent: AgentWrite)
{
  /** Pass on a refusal and drop the checked details. */
  async function checkAccess()
  {
    await agent.checkAccess();
  }
  return checkAccess;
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
      ...(agent ? { checkAccess: repeatCheck(agent) } : {}) };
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
