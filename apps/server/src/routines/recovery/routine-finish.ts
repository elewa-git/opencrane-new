/** @file Complete a routine occurrence only after its budget and Computer turn have ended. */
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { computerSummary } from '@opencrane/auth-computers/summary';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import {
  budgetRootAllowanceSetDataSchema,
  budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';
import {
  computerTurnStartedDataSchema,
  computerTurnClosedDataSchema,
} from '@opencrane/events-computers-turns';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { history } from '@opencrane/event-store/event-history';
import { RoutineEventType } from '@opencrane/events-routines-records';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import {
  ComputerTurnEventType,
  nativeDelegationTask,
} from '@opencrane/events-computers/delegation';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { chatTask } from '@opencrane/models-routing';
import {
  TurnExecutionMode,
  TurnStatus,
  nativeTurnCompleted,
} from '@opencrane/events-conversations-turns/fields';
import { computerReady, isComputerLifecycle } from '@opencrane/events-computers/lifecycle';
import { AppendRecovery, AppendStatus } from '@opencrane/event-store-receipts';

import { proveRoutineSuccess, successEvidenceSchema } from './routine-success.ts';
import { reservationRoot, settlementIdentity, turnIdentity } from './routine-spending.ts';
import { evidenceReference, readyComputer } from '../command-inputs.ts';
import {
  RoutineOutcome,
  RoutineReason,
  RoutineReply,
  RoutineStatus,
  appendTimeoutMs,
  evidenceTimeoutMs,
  turnLifecyclePrincipal,
} from '../choices.ts';

const id = recordIdSchema;
const inputSchema = z.strictObject({ routineId: id, occurrenceId: id,
  terminalEvidence: evidenceReference, successEvidence: successEvidenceSchema.optional() });
type Input = z.infer<typeof inputSchema>;
type Run = NonNullable<RoutineState['activeRun']>;
type Root = z.infer<typeof budgetRootAllowanceSetDataSchema>;
const turnFields = ['rootId', 'conversationId', 'turnId', 'threadId', 'requesterId',
  'assistantId', 'computerId', 'payingGroupId'] as const;

/** Identify the saved finish so a retry can recover the same result. */
function receipt(row: StoredEvent)
{
  return { status: RoutineReply.Confirmed, eventId: row.event.id, position: row.sequence };
}
/** Find the claimed run, any earlier finish and the routine’s state at that point. */
function savedRun(rows: StoredEvent[], input: Input)
{
  let state: RoutineState | undefined;
  let run: Run | undefined;
  let claimPosition = 0;
  let previous: StoredEvent | undefined;
  const completed = new Map<string, Run>();
  for (const row of rows) {
    state = foldRoutineHistory(state, row.event, completed);
    if (!run && state.activeRun?.occurrenceId === input.occurrenceId) {
      run = state.activeRun;
      claimPosition = row.sequence;
    }
    if (!previous && row.event.type === RoutineEventType.Finished &&
        state.lastRun?.occurrenceId === input.occurrenceId) {
      previous = row;
    }
  }
  if (!run || (!previous && state?.activeRun?.occurrenceId !== run.occurrenceId)) {
    throw new Error('Missing occurrence');
  }
  return { run, previous, claimPosition, state };
}
/** Require one matching allocation with a recorded stop for the selected run. */
function stoppedAllocation(rows: StoredEvent[], run: Run)
{
  let root: Root | undefined;
  let position = 0;
  let stopped = false;
  for (const row of rows) {
    if (row.event.type === BudgetEventType.RootAllowanceSet) {
      const saved = budgetRootAllowanceSetDataSchema.parse(row.event.data);
      if (saved.conversationId !== run.conversationId || saved.turnId !== run.turnId) {
        continue;
      }
      if (root || saved.requesterId !== run.definition.ownerId ||
          saved.assistantId !== run.definition.assistantId ||
          saved.payingGroupId !== run.definition.payingGroupId) {
        throw new Error('Changed allocation');
      }
      root = saved;
      position = row.sequence;
    } else if (row.event.type === BudgetEventType.RootStopped) {
      const savedStop = budgetRootStoppedDataSchema.parse(row.event.data);
      if (root && savedStop.rootId === root.rootId) {
        stopped = true;
      }
    }
  }
  if (!root || !stopped) {
    throw new Error('Missing stopped allocation');
  }
  return { root, position };
}
/** Collect stop events for the allocated root from the budget history. */
function rootStops(rows: StoredEvent[], root: Root)
{
  const matching: StoredEvent[] = [];
  for (const row of rows) {
    if (row.event.type !== BudgetEventType.RootStopped)
      continue;
    const stop = budgetRootStoppedDataSchema.parse(row.event.data);
    if (stop.rootId === root.rootId)
      matching.push(row);
  }
  return matching;
}
/** Check whether the routine requested a stop before the run ended. */
function hasRoutineStop(state: RoutineState | undefined)
{
  return state?.stopRequested === true;
}
/** Verify the recorded turn belongs to this run and its budget allocation. */
function requireTurn(row: StoredEvent, root: Root, run: Run)
{
  const event = row.event;
  const schema = event.type === ComputerTurnEventType.Started
    ? computerTurnStartedDataSchema : computerTurnClosedDataSchema;
  const turn = schema.parse(event.data);
  if (event.source !== EventSource.Server || event.principal?.kind !== PrincipalKind.System ||
      event.principal.id !== turnLifecyclePrincipal || turn.task !== chatTask ||
      turn.messageId !== run.messageId || turn.executionMode === TurnExecutionMode.MemoryFree ||
      (event.type === ComputerTurnEventType.Started && turn.executionMode !== TurnExecutionMode.Restricted)) {
    throw new Error('Invalid server turn');
  }
  for (const field of turnFields) {
    if (turn[field] !== root[field]) {
      throw new Error('Changed turn');
    }
  }
}
/** Require the closure to refer to the same task and binding as the recorded start. */
function requireMatchingClosure(start: StoredEvent, row: StoredEvent)
{
  const started = computerTurnStartedDataSchema.parse(start.event.data);
  const closed = computerTurnClosedDataSchema.parse(row.event.data);
  if (closed.task !== chatTask) {
    throw new Error('Wrong task');
  }
  const { executionMode: _startMode, ...expected } = started;
  const { executionMode: _closeMode, status: _status, budgetStopId: _stop,
    nativeTermination: _termination, ...actual } = closed;
  if (!isDeepStrictEqual(expected, actual)) {
    throw new Error('Changed closure binding');
  }
}
/** Require the recorded Computer generation to match the turn. */
function requireGeneration(summary: ComputerSummary, row: StoredEvent,
  allocation: ReturnType<typeof stoppedAllocation>)
{
  const ready = readyComputer.parse(summary.lifecycle?.event.data);
  const root = allocation.root;
  if (summary.lifecycle?.event.type !== computerReady ||
      ready.computerId !== root.computerId || ready.generation !== root.generation ||
      row.sequence <= allocation.position) {
    throw new Error('Changed generation');
  }
}
/** Require evidence of native termination for the requested closure. */
function requireNativeClosure(closed: StoredEvent | undefined, input: Input,
  summary: ComputerSummary, root: Root)
{
  const thread = summary.threads.get(root.threadId);
  if (!closed || closed.event.id !== input.terminalEvidence.eventId ||
      closed.sequence !== input.terminalEvidence.position || thread?.startedTurnIds.size !== 1) {
    throw new Error('Missing closure');
  }
  const termination = computerTurnClosedDataSchema.parse(closed.event.data);
  if (termination.task !== chatTask || termination.nativeTermination !== nativeTurnCompleted) {
    throw new Error('Missing native termination');
  }
}
/** Verify the start and closure and reject descendants that still need completion. */
function closure(rows: StoredEvent[], allocation: ReturnType<typeof stoppedAllocation>,
  run: Run, input: Input)
{
  const root = allocation.root;
  const summary = computerSummary.empty();
  let start: StoredEvent | undefined;
  let closed: StoredEvent | undefined;
  for (const row of rows) {
    const type = row.event.type;
    if (type !== ComputerTurnEventType.Started && type !== ComputerTurnEventType.Closed) {
      computerSummary.add(summary, row);
      continue;
    }
    const fields = turnIdentity.parse(row.event.data);
    // Refuse the first admission too: its delegation agreement may still be pending.
    if (fields.task === nativeDelegationTask && fields.rootId === root.rootId) {
      throw new Error('Descendants need tree completion');
    }
    if (fields.turnId === root.turnId) {
      requireTurn(row, root, run);
      requireGeneration(summary, row, allocation);
      if (type === ComputerTurnEventType.Started) {
        start ??= row;
      } else {
        if (!start) {
          throw new Error('Missing start');
        }
        requireMatchingClosure(start, row);
        closed ??= row;
      }
    }
    computerSummary.add(summary, row);
  }
  // Keep the stopped run interrupted even if its native turn completed before Stop arrived.
  requireNativeClosure(closed, input, summary, root);
}
/** Load one history within the caller’s deadline. */
async function load(store: EventStore, subject: string, silo: string, deadline: number)
{
  const rows = await history(store, subject, silo, deadline);
  if (performance.now() >= deadline) {
    throw new Error('History expired');
  }
  return rows;
}

/** Reject later events that change the allocation or settlement used to prove completion. */
function requireUnchangedAllocation(row: StoredEvent, root: Root,
  successReservationId: string | undefined)
{
  if (successReservationId && row.event.type === BudgetEventType.RootStopped) {
    const stop = budgetRootStoppedDataSchema.parse(row.event.data);
    if (stop.rootId === root.rootId)
      throw new Error('Root stop changed');
  }
  if (successReservationId && row.event.type === BudgetEventType.Reserved) {
    const hold = reservationRoot.parse(row.event.data);
    if (hold.rootId === root.rootId)
      throw new Error('Root spending changed');
  }
  if (successReservationId && row.event.type === BudgetEventType.Settled) {
    const settlement = settlementIdentity.parse(row.event.data);
    if (settlement.reservationId === successReservationId) {
      throw new Error('Root settlement changed');
    }
  }
  if (row.event.type !== BudgetEventType.RootAllowanceSet) {
    return;
  }
  const allocation = budgetRootAllowanceSetDataSchema.parse(row.event.data);
  if (allocation.rootId === root.rootId ||
      (allocation.conversationId === root.conversationId && allocation.turnId === root.turnId)) {
    throw new Error('Allocation changed');
  }
}
/** Reject a changed Computer lifecycle or later activity on this turn or private thread. */
function requireUnchangedTurn(row: StoredEvent, root: Root)
{
  if (isComputerLifecycle(row.event.type)) {
    throw new Error('Computer lifecycle changed');
  }
  const type = row.event.type;
  if (type !== ComputerTurnEventType.Started && type !== ComputerTurnEventType.Closed) {
    return;
  }
  const schema = type === ComputerTurnEventType.Started
    ? computerTurnStartedDataSchema : computerTurnClosedDataSchema;
  const turn = schema.parse(row.event.data);
  if (turn.rootId === root.rootId || turn.turnId === root.turnId ||
      turn.threadId === root.threadId) {
    throw new Error('Root or private thread changed');
  }
}
/** Read only new execution events and reject a different silo or an expired check. */
async function changesSince(store: EventStore, subject: string, silo: string,
  position: number, deadline: number)
{
  const rows: StoredEvent[] = [];
  for await (const row of store.readStream(subject, position + 1, deadline)) {
    if (row.event.silo !== silo || row.event.subject !== subject) {
      throw new Error('Wrong execution history');
    }
    rows.push(row);
  }
  if (performance.now() >= deadline) {
    throw new Error('Execution check expired');
  }
  return rows;
}
/** Prepare a final check for relevant budget and Computer changes before saving. */
function executionCheck(evidence: FinishEvidence, deadline: number,
  successReservationId: string | undefined)
{
  const { store, silo, root, budgetRows, computerRows } = evidence;
  let budgetPosition = budgetRows.at(-1)!.sequence;
  let computerPosition = computerRows.at(-1)!.sequence;
  /** Compare new events with the allocation and turn that proved the outcome. */
  async function check()
  {
    // Read only new records. Unrelated spending and chats cannot invalidate this ended turn.
    const budgetChanges = await changesSince(store, `budget-${silo}`, silo,
      budgetPosition, deadline);
    for (const row of budgetChanges) {
      requireUnchangedAllocation(row, root, successReservationId);
      budgetPosition = row.sequence;
    }
    const computerChanges = await changesSince(store, `computer-${root.assistantId}`, silo,
      computerPosition, deadline);
    for (const row of computerChanges) {
      requireUnchangedTurn(row, root);
      computerPosition = row.sequence;
    }
  }
  return check;
}
/** Permit another append only when the failed attempt could not have been published. */
function provenUnsaved(result: AppendResult)
{
  if (result.status !== AppendStatus.Conflict) {
    return false;
  }
  const outcome = result.outcome;
  if (outcome?.kind !== AppendRecovery.Unchanged &&
      outcome?.kind !== AppendRecovery.Changed) {
    return false;
  }
  return !outcome.possiblyPublished;
}
/** Require an ordinary budget stop and no routine prohibition for a normal finish. */
function requireNormalStop(rows: StoredEvent[], root: Root, state: RoutineState | undefined,
  computerSubject: string, input: Input)
{
  const stops = rootStops(rows, root);
  if (stops.length !== 1 || hasRoutineStop(state) || state?.status !== RoutineStatus.Active) {
    throw new Error('Root did not end normally');
  }
  const saved = stops[0]!.event;
  const stop = budgetRootStoppedDataSchema.parse(saved.data);
  if (saved.source !== EventSource.Models || saved.principal?.kind !== PrincipalKind.System ||
      saved.principal.id !== EventSource.Models || stop.reason !== RoutineReason.TurnEnded ||
      stop.sourceSubject !== computerSubject ||
      stop.sourcePosition !== input.terminalEvidence.position ||
      stop.sourceEventId !== input.terminalEvidence.eventId) {
    throw new Error('Root did not end normally');
  }
}
/** Check that the terminal event confirms completion of this turn. */
function requireCompletedTurn(rows: StoredEvent[], input: Input)
{
  /** Match the event named by the terminal evidence. */
  function isTerminal(row: StoredEvent)
  {
    return row.event.id === input.terminalEvidence.eventId;
  }
  const closed = rows.find(isTerminal);
  const terminal = computerTurnClosedDataSchema.parse(closed?.event.data);
  if (terminal.status !== TurnStatus.Completed)
    throw new Error('Turn did not complete');
}
/** Require model call and settlement evidence before reporting a successful outcome. */
async function verifiedOutcome(evidence: FinishEvidence, state: RoutineState | undefined)
{
  const { store, silo, input, run, root, budgetRows, computerRows, historyDeadline } = evidence;
  const stops = rootStops(budgetRows, root);
  if (!input.successEvidence) {
    const first = budgetRootStoppedDataSchema.parse(stops[0]?.event.data);
    if (first.reason === RoutineReason.TurnEnded && !hasRoutineStop(state)) {
      throw new Error('Normal finish needs call evidence');
    }
    return undefined;
  }
  const computerSubject = `computer-${root.assistantId}`;
  requireNormalStop(budgetRows, root, state, computerSubject, input);
  requireCompletedTurn(computerRows, input);
  const source = { store, silo };
  const occurrence = {
    root,
    definition: run.definition,
    routineId: input.routineId,
    occurrenceId: input.occurrenceId,
  };
  return proveRoutineSuccess(source, input.successEvidence, occurrence, budgetRows, historyDeadline);
}
/** Record the outcome and references that identify the completed occurrence. */
function finishEvent(silo: string, subject: string, input: Input, run: Run,
  success: Awaited<ReturnType<typeof proveRoutineSuccess>> | undefined): EventEnvelope
{
  const commandId = `routine-finish:${sha256HexOfJson([silo, input.routineId, input.occurrenceId])}`;
  const { definition: _definition, slot: _slot, firedAt: _firedAt,
    startBy: _startBy, source: _source, ...identity } = run;
  const data = success
    ? { ...identity, outcome: RoutineOutcome.Succeeded, reason: RoutineReason.CompanyCallConfirmed,
      terminalEvidence: input.terminalEvidence, ...success }
    : { ...identity, outcome: RoutineOutcome.Interrupted, reason: RoutineReason.RootStopped,
      terminalEvidence: input.terminalEvidence };
  return serverEvent({ commandId, subject, silo,
    type: RoutineEventType.Finished,
    principal: { kind: PrincipalKind.System, id: EventSource.Server },
    data });
}

/** Read the same budget and Computer records for verification and for the final access check. */
type FinishEvidence = {
  store: EventStore;
  silo: string;
  run: Run;
  input: Input;
  root: Root;
  budgetRows: StoredEvent[];
  computerRows: StoredEvent[];
  historyDeadline: number;
};

/** Keep the verified outcome with the position of the routine being updated. */
type FinishContext = FinishEvidence & {
  subject: string;
  rows: StoredEvent[];
  success: Awaited<ReturnType<typeof proveRoutineSuccess>> | undefined;
  requireCurrent: (() => Promise<void>) | undefined;
};
/** Append a conditional finish or recover its receipt without duplicating the event. */
async function publishFinish(context: FinishContext)
{
  const { store, silo, subject, rows, run, input, historyDeadline, success, requireCurrent } = context;
  const event = finishEvent(silo, subject, input, run, success);
  const writeDeadline = performance.now() + appendTimeoutMs;
  const successReservationId = success ? input.successEvidence?.reservationId : undefined;
  const checkExecution = executionCheck(context, writeDeadline, successReservationId);
  /** Recheck execution and any required leadership immediately before publishing. */
  async function checkCurrentExecution()
  {
    await checkExecution();
    await requireCurrent?.();
  }
  const command = { event, expectedSequence: rows.at(-1)!.sequence,
    deadline: writeDeadline, historyChecked: true as const, checkAccess: checkCurrentExecution };
  let result = await store.append(command);
  // Retry only a proven unsaved publication, keeping the original deadline and event identity.
  while (provenUnsaved(result) && performance.now() < writeDeadline) {
    const changed = await changesSince(store, subject, silo,
      command.expectedSequence, writeDeadline);
    rows.push(...changed);
    const current = savedRun(rows, input);
    if (current.previous)
      return receipt(current.previous);
    if (success && (hasRoutineStop(current.state) || current.state?.status !== RoutineStatus.Active)) {
      throw new Error('Run prohibited during finish');
    }
    if (!isDeepStrictEqual(current.run, run))
      throw new Error('Occurrence changed');
    command.expectedSequence = rows.at(-1)!.sequence;
    result = await store.append(command);
  }
  if (result.status !== AppendStatus.Appended && result.status !== AppendStatus.Conflict) {
    throw new Error('Finish not saved');
  }
  const latest = await load(store, subject, silo, historyDeadline);
  const saved = savedRun(latest, input).previous;
  if (!saved)
    throw new Error('Missing finish receipt');
  return receipt(saved);
}

type FinishOptions = {
  enabled?: boolean;
  replay?: boolean;
  requireCurrent?: () => Promise<void>;
};

/** Release only an ended, stopped run. Leave scheduling and money to their own commands. */
export async function finishRoutine(store: EventStore, silo: string, raw: Input,
  options: FinishOptions = {})
{
  if (options.enabled !== true || options.replay === true) {
    return { status: RoutineReply.Disabled };
  }
  try {
    const input = inputSchema.parse(raw);
    const subject = `routine-${input.routineId}`;
    const deadline = performance.now() + evidenceTimeoutMs;
    const rows = await load(store, subject, silo, deadline);
    const { run, previous, claimPosition, state } = savedRun(rows, input);
    const budgetSubject = `budget-${silo}`;
    const budgetRows = await load(store, budgetSubject, silo, deadline);
    const allocation = stoppedAllocation(budgetRows, run);
    if (allocation.position <= claimPosition) {
      throw new Error('Allocation precedes occurrence');
    }
    const computerSubject = `computer-${allocation.root.assistantId}`;
    const computerRows = await load(store, computerSubject, silo, deadline);
    closure(computerRows, allocation, run, input);
    if (previous)
      return receipt(previous);
    const evidence: FinishEvidence = {
      store, silo, run, input, root: allocation.root, budgetRows, computerRows,
      historyDeadline: deadline,
    };
    const success = await verifiedOutcome(evidence, state);
    const context: FinishContext = {
      ...evidence, subject, rows, success, requireCurrent: options.requireCurrent,
    };
    return await publishFinish(context);
  } catch {
    throw new Error('Routine finish refused');
  }
}
