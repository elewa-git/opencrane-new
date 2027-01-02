/** @file Keep private replies tied to the exact turn and computer that received the memory. */
import { WebSocket } from 'ws';
import { z } from 'zod';

import { computerSummary } from '@opencrane/auth-computers/summary';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import {
  readChatFacts, readChatStopRows,
} from '@opencrane/conversations-history-summary';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import {
  memoryContextRecordedDataSchema, readRecordedContext,
} from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { memoryChanges } from '@opencrane/memory-turn-privacy/watch-revisions';
import { invalidateMemoryAccess } from '@opencrane/memory-turn-privacy/withdrawal';
import { privateOutputClearedSchema } from '@opencrane/protocol-chat-feed';

import type {
  Admitted, Computer, Options, Report, TrackedTurn, TurnConnection,
} from './bridge.types.ts';
import { stopInvalidatedMemory } from './stop.ts';
import { StopDelivery } from './stop.types.ts';

const generationDeadlineMs = 10_000;
const memoryAction = memoryContextRecordedDataSchema.shape.action.enum;
const clearedData = z.strictObject({ type: privateOutputClearedSchema.shape.type,
  conversationId: z.string(), turnId: z.string(), threadId: z.string() });
const integer = z.int();
const generationData = z.object({ computerId: z.string(), generation: integer.positive() });

/** Require the saved input to identify the same requester, turn, thread and computer. */
function matchesPreparation(saved: MemoryContextRecord, active: TrackedTurn, computer: Computer)
{
  return saved.conversationId === active.turn.conversationId &&
    saved.turnId === active.turn.turnId &&
    saved.requesterId === active.turn.requesterId && saved.assistantId === computer.assistantId &&
    saved.computerId === computer.computerId && saved.generation === active.generation &&
    saved.threadId === active.turn.threadId;
}

/** Check for a recorded Stop before accepting late output from the private turn. */
async function hasSavedStop(options: Options, binding: MemoryContextRecord)
{
  const rows = await readChatStopRows(options.store, options.silo, binding.conversationId);
  for (const row of rows) {
    if (row.event.type !== ConversationEventType.TurnStopRequested)
      continue;
    const stop = agentTurnStopRequestedDataSchema.parse(row.event.data);
    if (stop.conversationId === binding.conversationId && stop.turnId === binding.turnId) {
      return true;
    }
  }
  return false;
}

/** Use the first saved event to identify the private input even after withdrawal. */
function savedPreparation(chat: ChatFacts)
{
  if (!chat.memoryContext)
    return undefined;
  const events = chat.memoryContext.events.values();
  const encoded = events.next().value;
  if (!encoded)
    return undefined;
  const binding = readRecordedContext(encoded).data;
  return { binding, context: chat.memoryContext };
}

/** Remove just this turn, leaving any replacement on the same conversation in place. */
function removeTurn(turns: TurnConnection['turns'], conversationId: string, active: TrackedTurn)
{
  const conversation = turns.get(conversationId);
  if (conversation?.get(active.turn.turnId) !== active)
    return;
  conversation.delete(active.turn.turnId);
  if (conversation?.size === 0)
    turns.delete(conversationId);
}

/** Read the current generation of this computer within the check deadline. */
function generation(options: Options, computer: Computer)
{
  /** Use a ready event only when it identifies this computer. */
  function readyGeneration(summary: ComputerSummary)
  {
    if (summary.lifecycle?.event.type !== computerReady)
      return undefined;
    const current = generationData.parse(summary.lifecycle.event.data);
    if (current.computerId !== computer.computerId)
      return undefined;
    return current.generation;
  }

  return readStreamSummary(options.store, options.silo, `computer-${computer.assistantId}`,
    computerSummary, performance.now() + generationDeadlineMs, readyGeneration);
}

/** Recheck the live socket after Recall has matched the saved withdrawal to this private turn. */
function withdrawalTarget(connection: TurnConnection, conversationId: string,
  active: TrackedTurn, binding: MemoryContextRecord)
{
  const { options, computer, socket, turns } = connection;
  let currentGeneration: number | undefined;
  /** Read the latest generation after checking the withdrawal in saved history. */
  async function refresh()
  {
    currentGeneration = await generation(options, computer);
  }
  /** Return the matching open socket without starting or reconnecting a computer. */
  function current()
  {
    if (currentGeneration !== binding.generation)
      return undefined;
    // Recheck live reports after the reaction's history read, without opening a connection.
    const conversation = turns.get(conversationId);
    const tracked = conversation?.get(active.turn.turnId);
    if (tracked !== active || socket.readyState !== WebSocket.OPEN) {
      return undefined;
    }
    return { silo: options.silo, binding, socket, pendingClearance: true };
  }
  return { silo: options.silo, store: options.store, current, refresh };
}

/** Confirm a change against the saved turn before clearing output or sending Stop. */
async function deliverTurn(connection: TurnConnection, conversationId: string, active: TrackedTurn)
{
  const { socket, options, computer, turns, clearOutput } = connection;
  if (socket.readyState !== WebSocket.OPEN)
    return;
  try {
    let chat = await readChatFacts(options.store, options.silo, conversationId, active.turn.turnId);
    const preparation = savedPreparation(chat);
    if (!preparation)
      return;
    const saved = preparation.binding;
    const request = { conversationId: saved.conversationId, turnId: saved.turnId,
      threadId: saved.threadId, inputGeneration: saved.inputGeneration };
    await invalidateMemoryAccess(options, request);
    await active.detect(preparation.context);
    chat = await readChatFacts(options.store, options.silo, conversationId, active.turn.turnId);
    const checkedPreparation = savedPreparation(chat);
    if (!checkedPreparation)
      return;
    const preparationBinding = checkedPreparation.binding;
    if (!matchesPreparation(preparationBinding, active, computer))
      return;
    const stopped = await hasSavedStop(options, preparationBinding);
    if (await generation(options, computer) !== active.generation) {
      clearOutput(preparationBinding);
      removeTurn(turns, conversationId, active);
      return;
    }
    if (stopped && !active.cleared) {
      // Keep saved Stop decisive even when a late completion arrives before this poll.
      clearOutput(preparationBinding);
      active.cleared = true;
    }
    if (chat.conversationClosed)
      clearOutput(preparationBinding);
    let hasInvalidation = false;
    for (const encoded of checkedPreparation.context.events.values()) {
      const event = readRecordedContext(encoded);
      if (event.data.action !== memoryAction.invalidated)
        continue;
      hasInvalidation = true;
      // Use saved preparation to keep the input generation independent of the invalidation.
      const binding = preparationBinding;
      const reaction = withdrawalTarget(connection, conversationId, active, binding);
      const result = await stopInvalidatedMemory(reaction, event);
      if (result === StopDelivery.Sent) {
        clearOutput(binding);
        active.cleared = true;
      }
    }
    // Keep a saved withdrawal until the computer also confirms that its buffers are clear.
    if (chat.conversationClosed && !hasInvalidation)
      removeTurn(turns, conversationId, active);
  } catch {
    // Retry on the next poll. Neither a failed read nor a sent frame proves termination.
  }
}

/** Track private turns on one computer connection until its replies have been cleared. */
export function memoryBridge(options: Options, computer: Computer, socket: WebSocket,
  clearOutput: (binding: MemoryContextRecord) => void)
{
  const observed = new Map<string, Pick<Report, 'sequence' | 'turnId' | 'threadId'>>();
  const turns = new Map<string, Map<string, TrackedTurn>>();
  const checking = new Map<string, Promise<void>>();
  const connection: TurnConnection = { options, computer, socket, turns, clearOutput };
  /** Discard observations and tracked replies when the computer disconnects. */
  function clear()
  {
    observed.clear();
    turns.clear();
  }
  socket.once('close', clear);
  /** Note the latest start report so an older acceptance cannot claim a replacement turn. */
  function observe(report: Report)
  {
    if (report.type === ComputerReportType.TurnStarted) {
      const pending = { sequence: report.sequence, turnId: report.turnId,
        threadId: report.threadId };
      observed.set(report.conversationId, pending);
    }
  }
  /** Accept only a clearance receipt for the tracked turn and thread. */
  function receive(value: ComputerFrame)
  {
    const receipt = clearedData.safeParse(value);
    if (!receipt.success)
      return false;
    const { conversationId, turnId, threadId } = receipt.data;
    const conversation = turns.get(conversationId);
    const tracked = conversation?.get(turnId);
    // Require checked withdrawal before a receipt can release this connection's tracking.
    if (tracked?.cleared && tracked.turn.threadId === threadId) {
      removeTurn(turns, conversationId, tracked);
    }
    return true;
  }
  /** Track an admitted private start only while its report and connection are current. */
  async function accept(report: Report, turn: Admitted)
  {
    if (turn.executionMode !== TurnExecutionMode.Restricted || turn.sharingClass)
      return;
    const savedGeneration = await generation(options, computer);
    if (savedGeneration === undefined ||
      observed.get(report.conversationId)?.sequence !== report.sequence ||
        socket.readyState !== WebSocket.OPEN)
      return;
    const active = { turn, generation: savedGeneration, cleared: false,
      detect: memoryChanges(options) };
    const conversation = turns.get(report.conversationId) ?? new Map<string, TrackedTurn>();
    conversation.set(turn.turnId, active);
    turns.set(report.conversationId, conversation);
  }
  /** Check every private reply awaiting clearance in this conversation. */
  async function deliver(conversationId: string)
  {
    const conversation = turns.get(conversationId);
    if (!conversation)
      return;
    // Keep completed replies and replacements separate until their buffers are cleared.
    for (const active of conversation.values())
      await deliverTurn(connection, conversationId, active);
  }
  /** Share the active withdrawal check across polls of the same conversation. */
  function poll(conversationId: string)
  {
    const pending = checking.get(conversationId);
    if (pending)
      return pending;
    /** Allow the next poll to read changes after this check finishes. */
    function finished()
    {
      checking.delete(conversationId);
    }
    const check = deliver(conversationId);
    const work = check.finally(finished);
    checking.set(conversationId, work);
    return work;
  }
  return { observe, accept, poll, receive };
}
