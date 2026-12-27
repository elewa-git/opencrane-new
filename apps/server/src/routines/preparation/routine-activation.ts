/** @file Check a routine’s preparation and budget before admitting one sender attempt. */
import { isDeepStrictEqual } from 'node:util';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { budgetExhaustedDataSchema } from '@opencrane/events-budgets/limits';
import {
  budgetRootAllowanceSetDataSchema,
  budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';
import { rootStartBudget } from '@opencrane/budgets-root/allowance';
import { history } from '@opencrane/event-store/event-history';
import { verifySaved } from '@opencrane/conversations-children-requests/saved-request';
import { BudgetEventType, BudgetScope } from '@opencrane/events-fields/budget';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { RoutineEventType, routineActivationSchema } from '@opencrane/events-routines-records';
import { AppendStatus } from '@opencrane/event-store-receipts';

import { loadRoutineRootPreparation } from './routine-root.ts';
import { RoutineReply } from '../choices.ts';

const activationRefused = 'Routine activation refused';

type Arguments = Parameters<typeof loadRoutineRootPreparation>;

// Record only the admission. A saved receipt never grants a caller permission to send.
/** Save admission and return only the receipt, which grants no permission to send. */
export async function admitRoutineActivation(store: Arguments[0], worker: Arguments[1],
  raw: Arguments[2], selection: Arguments[3], senderAttemptId: string)
{
  try {
    const attempt = { senderAttemptId, recordAdmission: true };
    const checked = await admit(store, worker, raw, selection, attempt);
    return checked.receipt;
  } catch {
    throw new Error(activationRefused);
  }
}

/** Inspect an existing activation without creating a missing admission. */
export async function readRoutineActivation(store: Arguments[0], worker: Arguments[1],
  raw: Arguments[2], selection: Arguments[3], senderAttemptId: string)
{
  const attempt = { senderAttemptId, recordAdmission: false };
  return admit(store, worker, raw, selection, attempt);
}

// Retain publication proof only in the live caller. Reading a receipt cannot recreate it.
/** Claim admission and keep proof of publication with the live sender. */
export async function claimRoutineActivation(...args: Parameters<typeof readRoutineActivation>)
{
  const [store, worker, raw, selection, senderAttemptId] = args;
  const attempt = { senderAttemptId, recordAdmission: true };
  return admit(store, worker, raw, selection, attempt);
}

type AdmissionAttempt = {
  senderAttemptId: string;
  recordAdmission: boolean;
};

/** Check the routine’s allowance and worker before recording or reading activation. */
async function admit(store: Arguments[0], worker: Arguments[1],
  raw: Arguments[2], selection: Arguments[3], attempt: AdmissionAttempt)
{
  const { senderAttemptId, recordAdmission } = attempt;
  recordIdSchema.parse(senderAttemptId);
  // Read growing budget history before preparation starts its access deadline.
  const budgetSubject = `budget-${worker.silo}`;
  const budgetRows = await history(store, budgetSubject, worker.silo, performance.now() + 10_000);
  const budget = rootStartBudget(budgetRows);
  const checked = await loadRoutineRootPreparation(store, worker, raw, selection, true);
  const { run, binding, deadline, preparation } = checked;
  const rootId = sha256HexOfJson([worker.silo, run.conversationId, run.turnId]);
  let allocation: StoredEvent | undefined;
  let legacyStop = false;
  /** Prevent release after a stop or after reported usage reaches the applicable limit. */
  function requireReleaseBudget()
  {
    if (legacyStop)
      throw new Error(activationRefused);
    try {
      budget.requireStart(rootId, new Date());
    } catch {
      throw new Error(activationRefused);
    }
  }
  /** Match earlier stop events to this run even when their stream omits the original limit. */
  function stopsLegacyScope(row: StoredEvent)
  {
    if (!allocation || row.event.type !== BudgetEventType.Exhausted)
      return false;
    const stop = budgetExhaustedDataSchema.parse(row.event.data);
    if (!('scope' in stop))
      return false;
    if (stop.scope === BudgetScope.Organisation)
      return true;
    if (stop.scope === BudgetScope.PayingGroup)
      return stop.scopeId === run.definition.payingGroupId;
    return stop.scopeId === run.definition.assistantId;
  }
  /** Require one matching allowance from Models and stop on evidence of exhausted funds. */
  function checkBudget(row: StoredEvent)
  {
    if (row.event.silo !== worker.silo || row.event.subject !== budgetSubject) {
      throw new Error(activationRefused);
    }
    if (row.event.type === BudgetEventType.RootStopped) {
      const stopped = budgetRootStoppedDataSchema.parse(row.event.data);
      if (stopped.rootId === rootId)
        throw new Error(activationRefused);
    }
    if (stopsLegacyScope(row))
      legacyStop = true;
    if (row.event.type !== BudgetEventType.RootAllowanceSet)
      return;
    const saved = budgetRootAllowanceSetDataSchema.parse(row.event.data);
    if (saved.rootId !== rootId && saved.conversationId !== run.conversationId)
      return;
    const expected = { ...binding, allowanceCents: saved.allowanceCents, rootId };
    if (allocation || !isDeepStrictEqual(saved, expected) ||
        row.event.source !== EventSource.Models || row.event.principal?.kind !== PrincipalKind.System ||
        row.event.principal.id !== EventSource.Models) {
      throw new Error(activationRefused);
    }
    allocation = row;
  }
  for (const row of budgetRows) checkBudget(row);
  if (!allocation)
    throw new Error(activationRefused);
  let budgetPosition = budgetRows.at(-1)!.sequence;
  const data = routineActivationSchema.parse({ version: 1, routineId: run.routineId,
    definitionRevision: run.definitionRevision, scheduleRevision: run.scheduleRevision,
    controlRevision: run.controlRevision, occurrenceId: run.occurrenceId, rootId: run.rootId,
    conversationId: run.conversationId, messageId: run.messageId, turnId: run.turnId,
    senderAttemptId, admission: { eventId: allocation.event.id, position: allocation.sequence } });
  const id = `routine-activation-${run.occurrenceId}`;
  const subject = `routine-${run.routineId}`;
  const event = serverEvent({ id, commandId: id, silo: worker.silo, subject, data,
    type: RoutineEventType.ActivationAdmitted,
    principal: { kind: PrincipalKind.System, id: EventSource.Server },
    });
  let saved: StoredEvent | undefined;
  let position = 0;
  /** Reject conflicting or duplicate admissions for this occurrence. */
  function checkRoutine(row: StoredEvent)
  {
    position = row.sequence;
    if (row.event.id !== id) {
      if (row.event.type !== event.type)
        return;
      const previous = routineActivationSchema.parse(row.event.data);
      if (previous.occurrenceId !== run.occurrenceId)
        return;
    }
    if (saved)
      throw new Error(activationRefused);
    verifySaved(row, event);
    saved = row;
  }
  for (const row of preparation.routineRows) checkRoutine(row);
  // Never repair a missing admission while inspecting an existing sender attempt.
  if (!recordAdmission && !saved)
    throw new Error(activationRefused);
  /** Apply spending since the last check without rereading the entire budget history. */
  async function readBudgetChanges()
  {
    for await (const row of store.readStream(budgetSubject, budgetPosition + 1, deadline)) {
      checkBudget(row);
      budget.apply(row);
      budgetPosition = row.sequence;
    }
  }
  /** Update the checked budget and routine from events saved since the previous read. */
  async function readChanges()
  {
    await readBudgetChanges();
    for await (const row of store.readStream(subject, position + 1, deadline)) checkRoutine(row);
  }
  /** Check spending again after the access and provider reads finish. */
  async function receiptState(started?: StoredEvent)
  {
    const state = await checked.receiptState(started);
    // Check this root's Stop after the awaited access and provider reads.
    // Read only new events; unrelated spending must not repeat confirmation.
    await readBudgetChanges();
    return state;
  }
  /** Confirm a stable preparation and sufficient budget within the original deadline. */
  async function confirm(started?: StoredEvent)
  {
    let before: Awaited<ReturnType<typeof receiptState>>;
    let after: typeof before;
    do {
      before = await receiptState(started);
      await checked.confirmPreparation(started);
      await readChanges();
      after = await receiptState(started);
    } while (!isDeepStrictEqual(before, after));
    preparation.checkTime();
    if (performance.now() >= deadline)
      throw new Error(activationRefused);
    return after;
  }
  let published = false;
  let confirmed = await confirm();
  while (!saved) {
    requireReleaseBudget();
    const before = confirmed;
    /** Reject activation if worker access, budget or the prepared receipt changed during checks. */
    async function checkAccess()
    {
      if (!await worker.checkCurrent(deadline)) {
        throw new Error(activationRefused);
      }
      await readChanges();
      const after = await receiptState();
      requireReleaseBudget();
      preparation.checkTime();
      if (!isDeepStrictEqual(before, after))
        throw new Error(activationRefused);
    }
    // Let storage order the final small checks against publication. Unrelated conflicts retry
    // within this same deadline; no second sender or renewed access window is created.
    const command = { event, expectedSequence: position, historyChecked: true as const,
      deadline, checkAccess };
    const result = await store.append(command);
    published = result.outcome?.kind === AppendStatus.Appended;
    confirmed = await confirm();
    if (!saved && result.status !== AppendStatus.Appended && result.status !== AppendStatus.Conflict) {
      throw new Error(activationRefused);
    }
  }
  const receipt = { status: RoutineReply.Confirmed, occurrenceId: run.occurrenceId,
    conversationId: run.conversationId, eventId: saved.event.id, position: saved.sequence,
    startBy: run.startBy, executionAvailable: false as const };
  /** Recheck authority and remaining funds immediately before releasing the run. */
  async function fresh()
  {
    await confirm();
    requireReleaseBudget();
  }
  /** Verify the saved start and spending limits before allowing the sender to proceed. */
  async function confirmStarted(started: StoredEvent | undefined)
  {
    if (!started)
      throw new Error(activationRefused);
    await confirm(started);
    requireReleaseBudget();
  }
  return { receipt, messageId: run.messageId, turnId: run.turnId, rootId, senderAttemptId,
    published, run, fresh, confirmStarted, deadline, provider: checked.provider };
}
