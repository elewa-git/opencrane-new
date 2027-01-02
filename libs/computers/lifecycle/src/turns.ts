/** @file Save the first Computer binding and final outcome for each admitted turn. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex } from '@opencrane/events-digest';
import { computerSummary } from '@opencrane/auth-computers/summary';
import type {
  ComputerSummary, TurnSummary, ThreadSummary,
} from '@opencrane/auth-computers/models/computer-summary';
import { TurnStatus } from '@opencrane/events-conversations-turns/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { z } from 'zod';
import { readStreamSummary, WrongSiloError } from '@opencrane/event-store-reads-summary';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { BudgetAdmissionRejected, TurnAdmissionRejected } from '@opencrane/conversations-admission-authority';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { requireThreadOwner } from '@opencrane/conversations-admission-authority/threads';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';
import { binding } from '@opencrane/conversations-admission/schema';
import {
  decideTurn,
  isFinalAdmissionRefusal,
  requestedTurn,
  startAuthority,
} from '@opencrane/conversations-admission';
import type {
  ComputerFacts,
  ExecutionMode,
  TurnBinding,
  TurnContext,
  TurnInput,
  WriteAuthority,
} from '@opencrane/conversations-admission/types';

/** Keep the execution choice on a start and the outcome on a close. */
type LifecycleDetails = {
  /** Preserve the restrictions agreed at admission. */
  executionMode?: ExecutionMode;
  /** Accept only terminal values when the Computer reports an outcome. */
  status?: Exclude<TurnInput['status'], typeof TurnStatus.Started>;
};

type ContextClass = 'shared_only';

/** Append one lifecycle event. Reports cannot reopen a closed turn. */
export async function turnCommand(store: EventStore, context: TurnContext, input: TurnInput) {
  const conversation = await readChatFacts(store, context.silo, input.conversationId, input.turnId);
  const requested = requestedTurn(conversation, context.assistantId);
  const subject = `computer-${context.assistantId}`;
  const facts = await computerFacts(store, context.silo, context.assistantId, input);
  const data = decideTurn(facts, conversation, input, context.computerId, requested);
  if (!data) return;
  let fresh: WriteAuthority | undefined;
  let routineDeadline: number | undefined;
  let confirmBudget: ((saved: StoredEvent | undefined) => Promise<void>) | undefined;
  let status = input.status;
  let refusal: TurnAdmissionRejected | undefined;
  requireThreadOwner(facts.threads, data);
  let executionMode = facts.turn?.lastStartExecutionMode;
  // Check current membership on repeats before returning the saved turn.
  if (input.status === TurnStatus.Started) {
    try {
      if (conversation.conversationClosed) {
        throw new TurnAdmissionRejected('Conversation is closed');
      }
      executionMode = startExecutionMode(facts, input);
      const admission = await startAuthority(store, context, conversation, facts, data,
        requested.executionMode, executionMode, input);
      routineDeadline = admission.deadline;
      if (admission.payer) data.payingGroupId = admission.payer;
      fresh = admission.fresh;
      confirmBudget = admission.confirmBudget;
    } catch (error) {
      if (!isFinalAdmissionRefusal(error)) throw error;
      refusal = error instanceof TurnAdmissionRejected
        ? error : new TurnAdmissionRejected(error.message, { cause: error });
      status = TurnStatus.Failed;
    }
  }
  const type = status === TurnStatus.Started ? 'computer.turn_started' : 'computer.turn_closed';
  const id = sha256Hex(`${context.computerId}:${input.turnId}:${type}`);
  const eventData: TurnBinding & LifecycleDetails & {
    assistantId: string; computerId: string;
    sharingClass?: ContextClass | undefined;
    budgetStopId?: string; nativeTermination?: 'turn_completed';
  } = { ...data, assistantId: context.assistantId, computerId: context.computerId };
  addNativeTermination(eventData, input, facts);
  if (refusal instanceof BudgetAdmissionRejected) eventData.budgetStopId = refusal.stopId;
  const event: EventEnvelope = serverEvent({
    id, commandId: id, type, subject, silo: context.silo,
    principal: { kind: 'system' as const, id: 'turn-lifecycle' },
    data: eventData,
  });
  addLifecycleDetails(eventData, status, executionMode);
  await fresh?.();
  const saved = await saveTurn(store, facts, event, data, routineDeadline, fresh);
  if (refusal) throw refusal;
  // Check authority and stops again after the separate computer append finishes.
  await confirmBudget?.(saved);
  await notifyChildStart(context, saved, status);
  if (input.status === TurnStatus.Started)
    return admittedTurn(data, executionMode);
  return undefined;
}

/** Tell the caller whether a new start was saved before it sends the child input. */
async function notifyChildStart(context: TurnContext, saved: StoredEvent | undefined,
  status: TurnInput['status']) {
  await context.onChildStartSaved?.(saved, status);
}

/** Only attach proof of termination to a turn that started. */
function addNativeTermination(data: { nativeTermination?: 'turn_completed' },
  input: TurnInput, facts: ComputerFacts) {
  if (input.status !== TurnStatus.Started && input.nativeTermination && facts.turn?.hasStart) {
    data.nativeTermination = input.nativeTermination;
  }
}

/** Return the thread and mode bound to the saved start. */
function admittedTurn(data: TurnBinding, executionMode: ExecutionMode | undefined) {
  return { ...data, threadId: z.string().parse(data.threadId),
    executionMode: executionMode ?? 'memory_free',
    ...(data.sharingClass ? { sharingClass: data.sharingClass } : {}) };
}

/** Preserve the original processing mode on a repeated start. */
function startExecutionMode(facts: ComputerFacts, input: TurnInput) {
  if (facts.turn?.hasStart) return facts.turn.lastStartExecutionMode ?? 'memory_free';
  return input.executionMode ?? 'memory_free';
}

/** Publish once and check the binding again if the command was already recorded. */
async function saveTurn(store: EventStore, facts: ComputerFacts,
  event: EventEnvelope, data: TurnBinding, deadline?: number, checkAccess?: WriteAuthority) {
  const id = event.id;
  const subject = event.subject;
  // Check repeats before skipping the store's search, even after NATS dedupe expires.
  const commandKey = JSON.stringify(['system', 'turn-lifecycle', id]);
  if (!facts.turn?.startCommandKeys?.has(commandKey)) {
    const command: AppendCommand = {
      expectedSequence: facts.sequence, historyChecked: true, event,
      ...(deadline === undefined || !checkAccess ? {} : { deadline, checkAccess }),
    };
    let result = await store.append(command);
    // Retry only a proven unsaved routine start, within its original access deadline.
    while (deadline !== undefined && performance.now() < deadline && canRetryRoutineStart(result)) {
      let sequence = command.expectedSequence;
      for await (const row of store.readStream(subject, sequence + 1, deadline)) {
        sequence = row.sequence;
      }
      // Validate changes after reading the new position, before retrying publication.
      // The routine check rejects lifecycle changes and activity on the selected thread.
      await checkAccess?.();
      command.expectedSequence = sequence;
      result = await store.append(command);
    }
    if (result.status !== 'appended') throw new Error('Turn append conflict or unavailable');
    const saved = await readEventAt(store, subject, result.sequence, performance.now() + 10_000);
    verifyBinding(saved?.event.id === id ? saved : undefined, data);
    return savedNewStart(result, saved);
  }
  verifyExistingStart(event, facts, data);
  return undefined;
}

/** Avoid treating a recovered acknowledgement as a new start. */
function savedNewStart(result: AppendResult, saved: StoredEvent | undefined) {
  if (result.outcome?.kind === 'duplicate_saved') return undefined;
  return saved;
}

/** Require the original binding when the start command has already been seen. */
function verifyExistingStart(event: EventEnvelope, facts: ComputerFacts, data: TurnBinding) {
  if (event.type === 'computer.turn_started') verifyBinding(facts.turn?.firstStart, data);
}

/** Retry only when the store confirms that the attempted write could not have landed. */
function canRetryRoutineStart(result: AppendResult) {
  if (result.status !== 'conflict') return false;
  const outcome = result.outcome;
  if (outcome?.kind !== 'conditional_rejection_unchanged' &&
      outcome?.kind !== 'conditional_rejection_changed') return false;
  return !outcome.possiblyPublished;
}

/** Keep later changes to the shared summary out of this decision. */
function copyThread(thread: ThreadSummary): ThreadSummary {
  return { owners: new Set(thread.owners), startedTurnIds: new Set(thread.startedTurnIds),
    restrictedTurnIds: new Set(thread.restrictedTurnIds) };
}

/** Take the relevant threads and turn from one position in the computer history. */
async function computerFacts(store: EventStore, silo: string, assistantId: string, input: TurnInput) {
  /** Copy only the submitted thread and the one named by an earlier start. */
  function take(summary: ComputerSummary, sequence: number): ComputerFacts {
    const storedTurn = summary.turns.get(input.turnId);
    let turn: TurnSummary | undefined;
    if (storedTurn) {
      turn = { ...storedTurn };
      if (storedTurn.startCommandKeys) turn.startCommandKeys = new Set(storedTurn.startCommandKeys);
      if (storedTurn.firstClose) turn.firstClose = { ...storedTurn.firstClose };
    }
    const threads = new Map<string, ThreadSummary>();
    const firstThread = turn?.firstStart && binding.parse(turn.firstStart.event.data).threadId;
    for (const threadId of [input.threadId, firstThread]) {
      if (threadId === undefined) continue;
      const thread = summary.threads.get(threadId);
      if (thread) threads.set(threadId, copyThread(thread));
    }
    return { control: summary.control, lifecycle: summary.lifecycle, turn, threads, sequence };
  }
  try {
    return await readStreamSummary(store, silo, `computer-${assistantId}`,
      computerSummary, performance.now() + 10_000, take);
  } catch (error) {
    if (error instanceof WrongSiloError) {
      throw new ReportRejected('Computer silo mismatch', { cause: error });
    }
    throw error;
  }
}

/** Refuse a retry if the stored turn names different work. */
function verifyBinding(saved: StoredEvent | undefined, expected: TurnBinding) {
  const stored = saved && binding.parse(saved.event.data);
  const expectedBinding = binding.parse(expected);
  if (!saved || JSON.stringify(stored) !== JSON.stringify(expectedBinding)) {
    throw new ReportRejected('Turn binding conflict');
  }
}

/** Keep execution mode on the start and the outcome on closure. */
function addLifecycleDetails(
  data: LifecycleDetails, status: TurnInput['status'], executionMode: ExecutionMode | undefined,
)
{
  if (status === TurnStatus.Started) {
    if (executionMode !== undefined)
      data.executionMode = executionMode;
  } else {
    data.status = status;
  }
}
