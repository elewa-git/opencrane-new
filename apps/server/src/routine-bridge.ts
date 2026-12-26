import { computerSummary, type ComputerSummary } from '@opencrane/auth/computer-summary';
import { readStreamSummary } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import {
  computerTurnStartedDataSchema,
  conversationCreatedDataSchema,
} from '@opencrane/events/data';
import { routineControlSchema, routineStopSchema } from '@opencrane/events/routines';
import { readRootStopEvidence } from '@opencrane/models/root-stop-evidence';
import { history } from '@opencrane/event-store/event-history';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import type { turnCommand } from '@opencrane/computers-lifecycle/turns';

type Turn = NonNullable<Awaited<ReturnType<typeof turnCommand>>>;
type TrackedTurn = { turn: Turn; generation: number; ended: boolean; outputCleared: boolean;
  started: z.infer<typeof computerTurnStartedDataSchema> };
type Root = z.infer<typeof budgetRootAllowanceSetDataSchema>;
type Options = { store: EventStore; silo: string;
  cancelRoutineStart?: (turnId: string) => void };
type Computer = { computerId: string; assistantId: string };
const identityFields = ['rootId', 'conversationId', 'turnId', 'threadId',
  'requesterId', 'payingGroupId'] as const;
const clearedData = z.object({ type: z.literal('private_output_cleared'),
  conversationId: z.string(), turnId: z.string(), threadId: z.string() });
const readyData = z.object({ computerId: z.string(), generation: z.int().positive() });

function sameTurn(root: Root, turn: Pick<Turn, typeof identityFields[number]>) {
  for (const field of identityFields) {
    if (root[field] !== turn[field]) {
      return false;
    }
  }
  return true;
}

async function allocatedRoot(options: Options, computer: Computer, turn: Turn) {
  const rows = await history(options.store, `budget-${options.silo}`, options.silo,
    performance.now() + 10_000);
  for (const row of rows) {
    if (row.event.type !== 'budget.root_allowance_set') {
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
function currentTurn(summary: ComputerSummary, root: Root, tracked: TrackedTurn) {
  if (summary.lifecycle?.event.type !== 'computer.ready') {
    return false;
  }
  const ready = readyData.parse(summary.lifecycle.event.data);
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

function matchesStartedTurn(root: Root, started: TrackedTurn['started']) {
  if (started.task !== 'chat_turn' || started.executionMode !== 'restricted') {
    return false;
  }
  if (!sameTurn(root, started)) {
    return false;
  }
  return started.computerId === root.computerId && started.assistantId === root.assistantId;
}

export function affectedRoutineOccurrence(type: string, value: unknown) {
  if (type === 'routine.run_stop_requested') {
    return routineStopSchema.parse(value).occurrenceId;
  }
  if (type === 'routine.paused' || type === 'routine.retired') {
    return routineControlSchema.parse(value).affectedRun;
  }
  return undefined;
}

function matchesSource(source: Awaited<ReturnType<typeof readRootStopEvidence>>,
  root: Root, silo: string, eventId: string) {
  const run = source.routine?.activeRun;
  if (!run || source.event.silo !== silo || source.event.id !== eventId) {
    return false;
  }
  return run.conversationId === root.conversationId && run.turnId === root.turnId &&
    run.definition.ownerId === root.requesterId &&
    run.definition.assistantId === root.assistantId &&
    run.definition.payingGroupId === root.payingGroupId;
}

export function routineStartRefusal(report: { type: string; senderAttemptId?: string | undefined },
  error: unknown) {
  if (report.type === 'agent.turn_started' && report.senderAttemptId !== undefined) {
    // Refuse only this prepared turn when prohibition wins before admission finishes.
    return 'Routine start unavailable';
  }
  throw error;
}

// Recover accepted starts only for cancellation. Reading saved history never starts work.
export function routineBridge(options: Options, computer: Computer, socket: WebSocket) {
  const turns = new Map<string, TrackedTurn>();
  const checking = new Map<string, Promise<void>>();
  let recovery: Promise<void> | undefined;
  function clear() {
    turns.clear();
  }
  socket.once('close', clear);
  function acceptedStart(summary: ComputerSummary, turnId: string) {
    if (summary.lifecycle?.event.type !== 'computer.ready') {
      return undefined;
    }
    const ready = readyData.parse(summary.lifecycle.event.data);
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
  async function accept(turn: Turn) {
    if (!turn.rootId || turn.executionMode !== 'restricted' || turn.sharingClass) {
      return;
    }
    function take(summary: ComputerSummary) {
      return acceptedStart(summary, turn.turnId);
    }
    const accepted = await readStreamSummary(options.store, options.silo,
      `computer-${computer.assistantId}`, computerSummary,
      performance.now() + 10_000, take);
    if (accepted && socket.readyState === WebSocket.OPEN) {
      const tracked = { turn, ...accepted, ended: false, outputCleared: false };
      turns.set(turn.turnId, tracked);
    }
  }
  function forgetFinished(tracked: TrackedTurn) {
    // Keep retrying interruption after output clearance until termination is also confirmed.
    if (tracked.ended && tracked.outputCleared) {
      turns.delete(tracked.turn.turnId);
    }
  }
  function ended(turnId: string) {
    const tracked = turns.get(turnId);
    if (tracked) {
      tracked.ended = true;
      forgetFinished(tracked);
    }
  }
  function receive(value: unknown) {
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
  function stopTrackedTurn(tracked: TrackedTurn) {
    const turn = tracked.turn;
    if (turns.get(turn.turnId) !== tracked || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    options.cancelRoutineStart?.(turn.turnId);
    const frame = { type: 'stop', conversationId: turn.conversationId,
      turnId: turn.turnId, threadId: turn.threadId };
    socket.send(JSON.stringify(frame));
  }
  async function stopAfterProhibition(tracked: TrackedTurn, root: Root,
    subject: string, row: StoredEvent) {
    // Reserve one second for Stop delivery within the two-second interruption limit.
    const validationDeadline = performance.now() + 1000;
    try {
      const source = await readRootStopEvidence(options.store, subject,
        row.sequence, validationDeadline);
      if (!matchesSource(source, root, options.silo, row.event.id)) {
        return;
      }
      function take(summary: ComputerSummary) {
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
  async function deliver(tracked: TrackedTurn) {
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
    const deadline = performance.now() + 10_000;
    for await (const row of options.store.readStream(subject, preparation.claimPosition, deadline)) {
      const occurrenceId = affectedRoutineOccurrence(row.event.type, row.event.data);
      if (occurrenceId !== preparation.occurrenceId) {
        continue;
      }
      await stopAfterProhibition(tracked, root, subject, row);
      return;
    }
  }
  async function restoreStarts() {
    function take(summary: ComputerSummary) {
      const recovered: TrackedTurn[] = [];
      for (const saved of summary.turns.values()) {
        const row = saved.firstStart;
        if (!row || row.event.source !== 'opencrane-server' ||
            row.event.principal?.id !== 'turn-lifecycle') {
          continue;
        }
        const started = computerTurnStartedDataSchema.parse(row.event.data);
        if (started.task !== 'chat_turn' || !started.rootId || started.executionMode !== 'restricted' ||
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
      `computer-${computer.assistantId}`, computerSummary, performance.now() + 10_000, take);
    if (socket.readyState === WebSocket.OPEN) {
      for (const tracked of recovered) {
        turns.set(tracked.turn.turnId, tracked);
      }
    }
  }
  function recover() {
    if (!recovery) {
      function retry(error: unknown): never {
        recovery = undefined;
        throw error;
      }
      // Share startup recovery across chats. Later starts enter through accept.
      recovery = restoreStarts().catch(retry);
    }
    return recovery;
  }
  async function check(conversationId: string) {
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
  function poll(conversationId: string) {
    const pending = checking.get(conversationId);
    if (pending) {
      return pending;
    }
    function finished() {
      checking.delete(conversationId);
    }
    const work = check(conversationId).finally(finished);
    checking.set(conversationId, work);
    return work;
  }
  return { accept, ended, receive, poll, recover };
}
