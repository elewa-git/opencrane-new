/** @file Interrupt accepted routine turns when the event log records a reason to stop. */
import { WebSocket } from 'ws';
import { z } from 'zod';

import { computerSummary } from '@opencrane/auth-computers/summary';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { readRootStopEvidence } from '@opencrane/budgets-stop-evidence';
import { history } from '@opencrane/event-store/event-history';
import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { chatTask } from '@opencrane/models-routing';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import {
  RoutineEventType,
  routineControlSchema,
  routineStopSchema,
} from '@opencrane/events-routines-records';
import { EventSource } from '@opencrane/events-envelope';

import { readyComputer } from '../command-inputs.ts';
import { RoutineFrame, evidenceTimeoutMs, turnLifecyclePrincipal } from '../choices.ts';

type Turn = NonNullable<Awaited<ReturnType<typeof turnCommand>>>;
type TrackedTurn = { turn: Turn; generation: number; ended: boolean; outputCleared: boolean;
  started: z.infer<typeof computerTurnStartedDataSchema> };
type Root = z.infer<typeof budgetRootAllowanceSetDataSchema>;
type Options = { store: EventStore; silo: string;
  cancelRoutineStart?: (turnId: string) => void };
type StartReport = { type: string; senderAttemptId?: string | undefined };
type Computer = { computerId: string; assistantId: string };
const identityFields = ['rootId', 'conversationId', 'turnId', 'threadId',
  'requesterId', 'payingGroupId'] as const;
const clearedData = z.object({ type: z.literal(RoutineFrame.Cleared),
  conversationId: z.string(), turnId: z.string(), threadId: z.string() });

/** Compare the saved allocation with the identity fields of the connected turn. */
function sameTurn(root: Root, turn: Pick<Turn, typeof identityFields[number]>)
{
  for (const field of identityFields) {
    if (root[field] !== turn[field]) {
      return false;
    }
  }
  return true;
}

/** Find the matching budget allocation for this Computer and turn. */
async function allocatedRoot(options: Options, computer: Computer, turn: Turn)
{
  const rows = await history(options.store, `budget-${options.silo}`, options.silo,
    performance.now() + 10_000);
  for (const row of rows) {
    if (row.event.type !== BudgetEventType.RootAllowanceSet) {
      continue;
    }
    const root = budgetRootAllowanceSetDataSchema.parse(row.event.data);
    if (root.rootId !== turn.rootId) {
      continue;
    }
    if (!sameTurn(root, turn)) {
      return undefined;
    }
    if (root.computerId !== computer.computerId || root.assistantId !== computer.assistantId) {
      return undefined;
    }
    return root;
  }
  return undefined;
}

// Keep the accepted start identity after completion until its private output is cleared.
/** Check that this start still belongs to the same Computer generation and thread. */
function currentTurn(summary: ComputerSummary, root: Root, tracked: TrackedTurn)
{
  if (summary.lifecycle?.event.type !== computerReady) {
    return false;
  }
  const ready = readyComputer.parse(summary.lifecycle.event.data);
  const turn = summary.turns.get(root.turnId);
  if (ready.computerId !== root.computerId || ready.generation !== root.generation ||
      !turn?.hasStart) {
    return false;
  }
  const thread = summary.threads.get(root.threadId);
  if (thread?.startedTurnIds.size !== 1 || !thread.startedTurnIds.has(root.turnId)) {
    return false;
  }
  // Retain the accepted start because the shared summary drops its details on completion.
  const started = computerTurnStartedDataSchema.parse(turn.firstStart?.event.data ?? tracked.started);
  return matchesStartedTurn(root, started);
}

/** Match the recorded start to the Computer, assistant and allocated turn. */
function matchesStartedTurn(root: Root, started: TrackedTurn['started'])
{
  if (started.task !== chatTask || started.executionMode !== TurnExecutionMode.Restricted) {
    return false;
  }
  if (!sameTurn(root, started)) {
    return false;
  }
  return started.computerId === root.computerId && started.assistantId === root.assistantId;
}

/** Read the affected occurrence from a stop or other routine control event. */
export function affectedRoutineOccurrence(type: string, value: StoredEvent['event']['data'])
{
  if (type === RoutineEventType.StopRequested) {
    return routineStopSchema.parse(value).occurrenceId;
  }
  if (type === RoutineEventType.Paused || type === RoutineEventType.Retired) {
    return routineControlSchema.parse(value).affectedRun;
  }
  return undefined;
}

/** Verify the event that stopped the run belongs to this budget allocation and silo. */
function matchesSource(source: Awaited<ReturnType<typeof readRootStopEvidence>>,
  root: Root, silo: string, eventId: string)
{
  const run = source.routine?.activeRun;
  if (!run || source.event.silo !== silo || source.event.id !== eventId) {
    return false;
  }
  return run.conversationId === root.conversationId && run.turnId === root.turnId &&
    run.definition.ownerId === root.requesterId &&
    run.definition.assistantId === root.assistantId &&
    run.definition.payingGroupId === root.payingGroupId;
}

/** Return a safe refusal only for an admitted sender’s pending start. */
export function routineStartRefusal(report: StartReport)
{
  if (report.type === ComputerReportType.TurnStarted && report.senderAttemptId !== undefined)
    return 'Routine start unavailable';
  return undefined;
}

// Recover accepted starts only for cancellation. Reading saved history never starts work.
/** Track accepted starts on this socket so stopped runs can be interrupted safely. */
export function routineBridge(options: Options, computer: Computer, socket: WebSocket)
{
  const turns = new Map<string, TrackedTurn>();
  const checking = new Map<string, Promise<void>>();
  let recovery: Promise<void> | undefined;
  /** Forget starts when the Computer disconnects. */
  function clear()
  {
    turns.clear();
  }
  socket.once('close', clear);
  /** Recover the first accepted start only for this ready Computer. */
  function acceptedStart(summary: ComputerSummary, turnId: string)
  {
    if (summary.lifecycle?.event.type !== computerReady) {
      return undefined;
    }
    const ready = readyComputer.parse(summary.lifecycle.event.data);
    if (ready.computerId !== computer.computerId) {
      return undefined;
    }
    const firstStart = summary.turns.get(turnId)?.firstStart;
    if (!firstStart) {
      return undefined;
    }
    const started = computerTurnStartedDataSchema.parse(firstStart.event.data);
    return { generation: ready.generation, started };
  }
  /** Track a restricted routine turn after checking its saved start and open socket. */
  async function accept(turn: Turn)
  {
    if (!turn.rootId || turn.executionMode !== TurnExecutionMode.Restricted || turn.sharingClass) {
      return;
    }
    /** Look up the accepted start for the requested turn in the Computer summary. */
    function take(summary: ComputerSummary)
    {
      return acceptedStart(summary, turn.turnId);
    }
    const accepted = await readStreamSummary(options.store, options.silo,
      `computer-${computer.assistantId}`, computerSummary,
      performance.now() + evidenceTimeoutMs, take);
    if (accepted && socket.readyState === WebSocket.OPEN) {
      const tracked = { turn, ...accepted, ended: false, outputCleared: false };
      turns.set(turn.turnId, tracked);
    }
  }
  /** Release tracking once termination and private output clearance are both confirmed. */
  function forgetFinished(tracked: TrackedTurn)
  {
    // Keep retrying interruption after output clearance until termination is also confirmed.
    if (tracked.ended && tracked.outputCleared) {
      turns.delete(tracked.turn.turnId);
    }
  }
  /** Record termination while retaining any outstanding request to clear private output. */
  function ended(turnId: string)
  {
    const tracked = turns.get(turnId);
    if (tracked) {
      tracked.ended = true;
      forgetFinished(tracked);
    }
  }
  /** Recognise output clearance and apply it only to the matching conversation and thread. */
  function receive(value: ComputerFrame)
  {
    const receipt = clearedData.safeParse(value);
    if (!receipt.success) {
      return false;
    }
    const { conversationId, turnId, threadId } = receipt.data;
    const tracked = turns.get(turnId);
    if (tracked?.turn.conversationId === conversationId && tracked.turn.threadId === threadId) {
      tracked.outputCleared = true;
      forgetFinished(tracked);
    }
    return true;
  }
  /** Cancel the pending start and send a stop on the original open socket. */
  function stopTrackedTurn(tracked: TrackedTurn)
  {
    const turn = tracked.turn;
    if (turns.get(turn.turnId) !== tracked || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    options.cancelRoutineStart?.(turn.turnId);
    const frame = { type: RoutineFrame.Stop, conversationId: turn.conversationId,
      turnId: turn.turnId, threadId: turn.threadId };
    socket.send(JSON.stringify(frame));
  }
  /** Interrupt a prohibited turn even if the final evidence check is unavailable. */
  async function stopAfterProhibition(tracked: TrackedTurn, root: Root,
    subject: string, row: StoredEvent)
  {
    // Reserve one second for Stop delivery within the two-second interruption limit.
    const validationDeadline = performance.now() + 1000;
    try {
      const source = await readRootStopEvidence(options.store, subject,
        row.sequence, validationDeadline);
      if (!matchesSource(source, root, options.silo, row.event.id)) {
        return;
      }
      /** Confirm the tracked turn still belongs to this allocation. */
      function take(summary: ComputerSummary)
      {
        return currentTurn(summary, root, tracked);
      }
      const current = await readStreamSummary(options.store, options.silo,
        `computer-${computer.assistantId}`, computerSummary, validationDeadline, take);
      if (!current) {
        return;
      }
    } catch {
      // Stop the accepted turn when evidence is unavailable after a saved prohibition.
      // Grant no access or permission to resume through this cancellation path.
      stopTrackedTurn(tracked);
      return;
    }
    stopTrackedTurn(tracked);
  }
  /** Find an event that requires interrupting this particular run. */
  async function deliver(tracked: TrackedTurn)
  {
    const turn = tracked.turn;
    const chat = await readChatFacts(options.store, options.silo, turn.conversationId, turn.turnId);
    const created = conversationCreatedDataSchema.parse(chat.created);
    if (!('routinePreparation' in created) || !created.routinePreparation) {
      return;
    }
    const preparation = created.routinePreparation;
    const root = await allocatedRoot(options, computer, turn);
    if (!root || root.generation !== tracked.generation) {
      return;
    }
    const subject = `routine-${preparation.routineId}`;
    const deadline = performance.now() + evidenceTimeoutMs;
    for await (const row of options.store.readStream(subject, preparation.claimPosition, deadline)) {
      const occurrenceId = affectedRoutineOccurrence(row.event.type, row.event.data);
      if (occurrenceId !== preparation.occurrenceId) {
        continue;
      }
      await stopAfterProhibition(tracked, root, subject, row);
      return;
    }
  }
  /** Restore accepted turns for cancellation after reconnecting to the Computer. */
  async function restoreStarts()
  {
    /** Select recoverable starts from the summary of this Computer’s generation. */
    function take(summary: ComputerSummary)
    {
      const recovered: TrackedTurn[] = [];
      for (const saved of summary.turns.values()) {
        const row = saved.firstStart;
        if (!row || row.event.source !== EventSource.Server ||
            row.event.principal?.id !== turnLifecyclePrincipal) {
          continue;
        }
        const started = computerTurnStartedDataSchema.parse(row.event.data);
        if (started.task !== chatTask || !started.rootId || started.executionMode !== TurnExecutionMode.Restricted ||
            turns.has(started.turnId)) {
          continue;
        }
        const accepted = acceptedStart(summary, started.turnId);
        if (accepted) {
          const turn: Turn = { ...started, executionMode: started.executionMode };
          const tracked = { turn, ...accepted, ended: false, outputCleared: false };
          recovered.push(tracked);
        }
      }
      return recovered;
    }
    const recovered = await readStreamSummary(options.store, options.silo,
      `computer-${computer.assistantId}`, computerSummary, performance.now() + evidenceTimeoutMs, take);
    if (socket.readyState === WebSocket.OPEN) {
      for (const tracked of recovered) {
        turns.set(tracked.turn.turnId, tracked);
      }
    }
  }
  /** Clear failed startup recovery so the next poll can try again with the original socket. */
  async function recoverStarts()
  {
    try {
      await restoreStarts();
    } catch (error) {
      recovery = undefined;
      throw error;
    }
  }

  /** Share one recovery attempt among conversations using the same socket. */
  function recover()
  {
    if (!recovery)
      recovery = recoverStarts();
    return recovery;
  }

  /** Retry outstanding interruptions for one conversation until the Computer confirms. */
  async function check(conversationId: string)
  {
    try {
      await recover();
      for (const tracked of turns.values()) {
        if (tracked.turn.conversationId === conversationId) {
          await deliver(tracked);
        }
      }
    } catch {
      // Retry until the computer confirms reply clearance, even after the turn has ended.
    }
  }
  /** Share a single in-flight check for each conversation. */
  function poll(conversationId: string)
  {
    const pending = checking.get(conversationId);
    if (pending) {
      return pending;
    }
    /** Release this conversation’s pending check so the next poll can run. */
    function finished()
    {
      checking.delete(conversationId);
    }
    const inspection = check(conversationId);
    const work = inspection.finally(finished);
    checking.set(conversationId, work);
    return work;
  }
  return { accept, ended, receive, poll, recover };
}
