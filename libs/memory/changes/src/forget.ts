/** @file Hide a reviewed Memory revision and recover correction or deletion receipts. */

import { authorityFence } from '@opencrane/authz-checks/authority';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { PrincipalKind as Principal } from '@opencrane/events-envelope';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { memoryForgottenEventSchema } from '@opencrane/events-memory-records';
import {
  memoryAccessChecks, resolveScope, scopeAccess, requireForgetAccess, MemoryRefused,
} from '@opencrane/memory';
import { confirmChange, changeRefused } from '@opencrane/memory-change-access/change-authority';
import type { AgentChange } from '@opencrane/memory-change-access/change-authority.types';
import {
  commandReference, commandHistory,
} from '@opencrane/memory-command-recovery/command-history';
import { JournalStage } from '@opencrane/memory-command-recovery/command-history.types';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { acquireMemoryWrite } from '@opencrane/memory-write-admission/admission';
import {
  readChangeTarget, readCommandBody,
} from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { ScopePurpose } from '@opencrane/memory/permissions';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { memoryForgetCommandSchema } from '@opencrane/protocol-memory-changes/forget';
import type {
  MemoryChangeTarget, MemoryForgetCommand as Input,
} from '@opencrane/protocol-memory-changes/types';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import {
  MemoryChangeOperation, MemoryChangeOutcome,
} from '@opencrane/protocol-memory-receipts/values';

import { commandHistoryMs } from './commands.types.ts';
import type { ChangeAudience, ChangeHistory, ForgetAttempt } from './commands.types.ts';
import { changeReceipt } from './change-receipt.logic.ts';
import { requireTarget } from './forget-target.procedure-step.ts';

const forgetLockMs = 1_000;

/** Check that a retry refers to the same fact and revision as the saved deletion. */
function originalForget(row: StoredEvent, rows: StoredEvent[], input: Input, memoryId: string,
  audience: ChangeAudience)
{
  if (row.event.type !== MemoryChangeEventType.Forgotten) {
    throw new MemoryConflict();
  }
  const saved = memoryForgottenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data) || saved.data.memoryId !== memoryId ||
    saved.data.expectedRevision !== input.expectedRevision) {
    throw new MemoryConflict();
  }
  return changeReceipt(row, rows, audience);
}

/** Verify the exact fact and revision before allowing the caller to forget it. */
export async function forget(options: MemoryOptions, requester: string,
  params: MemoryInput<MemoryChangeTarget>, raw: MemoryInput<Input>, agent?: AgentChange)
{
  const target = readChangeTarget(params);
  const scope = await resolveScope(options, requester, target.scopeId);
  if (agent && (scope.scopeKind !== MemoryScopeKind.Person || scope.ownerId !== requester)) {
    throw new MemoryRefused();
  }
  const principalKind = agent ? Principal.Agent : Principal.Human;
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
  async function execute()
  {
    const attempt = {
      requester, scope, reference, fresh, principalKind, memoryId, audience: initialAccess.audience,
      agent,
    };
    return forgetLocked(options, input, state, attempt);
  }
  /** Bound the lock wait by the time left for the original access check. */
  function lockOptions()
  {
    // Allow slow database replies while keeping the original two-second access limit.
    const remainingMs = Math.max(0, fresh.deadline - performance.now());
    return { timeoutMs: Math.min(forgetLockMs, remainingMs) };
  }
  /** Keep other commands from changing this fact while checking the revision. */
  async function lockFact()
  {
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
async function humanAuthority(options: MemoryOptions, requester: string, scope: Scope)
{
  const fresh = await authorityFence(options.store, performance.now(), [`member-${requester}`]);
  const checks = memoryAccessChecks(options, requester, fresh);
  await readActiveMember(options.store, options.binding, requester, GranteeKind.Member, checks.applied);
  const access = await scopeAccess(options, requester, scope, ScopePurpose.DescribeRights, checks);
  requireForgetAccess(access);
  return fresh;
}

/**
 * Prepare the deletion for the reviewed revision without copying the old text into the event.
 * Preserve the originating turn when the request came from an assistant.
 */
function removalEvent(options: MemoryOptions, input: Input, attempt: ForgetAttempt)
{
  const { scope, memoryId, reference, requester, principalKind, agent } = attempt;
  const data = { schemaVersion: 1, ...scope, memoryId,
    expectedRevision: input.expectedRevision, revision: input.expectedRevision + 1 };
  let correlation = {};
  if (agent) {
    correlation = { conversation: agent.conversation, turn: agent.turn, request: agent.requestId };
  }
  const proposed = serverEvent({ id: reference, commandId: input.commandId,
    silo: options.silo, subject: `scope-${scope.scopeId}`, type: MemoryChangeEventType.Forgotten,
    principal: { kind: principalKind, id: requester }, correlation, data });
  return memoryForgottenEventSchema.parse(proposed);
}

/** Check for a saved receipt again before recording the deletion of this revision. */
async function forgetLocked(options: MemoryOptions, input: Input, state: ChangeHistory,
  attempt: ForgetAttempt)
{
  const { requester, scope, memoryId, fresh, reference, audience, agent, principalKind } = attempt;
  const journal = commandJournal(options.keyDirectory!, reference);
  const factReference = commandReference(options.silo, scope.scopeId, requester, memoryId);
  const reservation = commandJournal(options.keyDirectory!, `fact-${factReference}`);
  const metadata = { operation: MemoryChangeOperation.Forget, memoryId, ...input };
  const inputDigest = sha256HexOfJson(metadata);
  /** Keep the final history check within the remaining time for an agent request. */
  function historyDeadline()
  {
    const deadline = performance.now() + commandHistoryMs;
    return agent ? Math.min(fresh.deadline, deadline) : deadline;
  }
  /** Clear the reservation only after matching the saved deletion. */
  function recoveredReceipt(row: StoredEvent, rows: StoredEvent[])
  {
    const receipt = originalForget(row, rows, input, memoryId, audience);
    journal.remove();
    // Remove the reservation only after history proves the fact is permanently forgotten.
    reservation.remove();
    return receipt;
  }
  const lookup = { scopeId: scope.scopeId, requester, commandId: input.commandId, principalKind };
  /** Recover a saved deletion or report a conflict if another change took its place. */
  async function reconcile()
  {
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
    if (agent || pending.operation !== MemoryChangeOperation.Forget ||
      pending.inputDigest !== inputDigest || pending.stage === JournalStage.Failed) {
      throw new MemoryConflict();
    }
    return { outcome: MemoryChangeOutcome.Unconfirmed };
  }
  const expectedSequence = state.rows.at(-1)?.sequence ?? 0;
  const event = removalEvent(options, input, attempt);
  const identity = { silo: options.silo, ...scope, memoryId, revision: input.expectedRevision };
  const position = await options.store.head(`scope-${scope.scopeId}`, fresh.deadline);
  await fresh();
  if (position !== expectedSequence) {
    return reconcile();
  }
  // Keep uncertain attempts across restart. This record never authorises key recovery or a resend.
  const entry = { operation: MemoryChangeOperation.Forget, identity, requester, principalKind,
    commandId: input.commandId, inputDigest, expectedSequence,
    stage: JournalStage.AwaitingConfirmation };
  /** Confirm the requester still has permission at the point of append. */
  async function checkAccess()
  {
    await confirmChange(options, requester, fresh, agent);
  }
  journal.save(entry);
  const command = { event, expectedSequence, historyChecked: true as const,
    deadline: fresh.deadline, ...(agent ? { checkAccess } : {}) };
  const result = await appendForget(options, command, agent);
  if (result.status === AppendStatus.Unavailable) {
    return { outcome: MemoryChangeOutcome.Unconfirmed };
  }
  if (result.status === AppendStatus.Appended) {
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
  command: Parameters<MemoryOptions['store']['append']>[0], agent?: AgentChange)
{
  try {
    const result = await options.store.append(command);
    if (result.status === AppendStatus.Unavailable && agent &&
      result.cause instanceof Error && changeRefused(result.cause)) {
      throw result.cause;
    }
    return result;
  } catch (error) {
    if (agent && error instanceof Error && changeRefused(error)) {
      throw error;
    }
    return { status: AppendStatus.Unavailable } as const;
  }
}
