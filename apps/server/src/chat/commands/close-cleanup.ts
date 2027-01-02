/** @file Settle pending turns and stop the matching private process after a chat closes. */

import { stopFrame } from '@opencrane/conversations-frames';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { PrincipalKind } from '@opencrane/events-envelope';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { TurnStatus, TurnStopReason } from '@opencrane/events-conversations-turns/fields';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex } from '@opencrane/events-digest';
import { z } from 'zod';

import { closeCleanupPrincipal } from '@opencrane/events-conversations/names';
import type { WebSocket } from 'ws';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { ChatRows } from '@opencrane/conversations-bridge/input/types';
import type { Assistant, SavedTurns } from '@opencrane/conversations-closure/history/types';
import { turnData, privateExits, postedInputs, savedTurns, conversationSequence, recoverableTerminal }
  from '@opencrane/conversations-closure/history';
import { history } from '@opencrane/computers-lifecycle';
import { chatHistory } from '@opencrane/conversations-writes';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';

import type { ClosedChat, CloseCleanupCursor, TurnRecovery } from './close-cleanup.types.ts';

type Link = { socket: WebSocket; connectionId: number; sentStops: Map<string, number> };
type Options = { silo: string; store: EventStore };
type CleanupDecision = { pending: boolean; stop: boolean };
type CleanupWriter = { rows: ChatRows; saved: SavedTurns; sequence: number;
  computerStarts?: { turnIds: Set<string>; sequence: number } };
// A missing current Computer leaves only the binding saved with each turn.
const noCurrentComputer = '';
const recoveryItemLimit = 32;
const recoveryTimeLimitMs = 1000;
const stopRetryDelayMs = 1000;
const terminalAttempts = 3;
const computerData = z.object({ computerId: z.string() });

/** Reuse the same event id when closing a turn again after a restart. */
function failureId(conversationId: string, turnId: string)
{
  return sha256Hex(`conversation-closed:${conversationId}:${turnId}`);
}

/** Check which turns started and remember the position used for the check. */
async function computerStarts(options: Options, assistantId: string)
{
  const started = new Set<string>();
  const rows = await history(options.store, `computer-${assistantId}`);
  let sequence = 0;
  for (const row of rows) {
    sequence = Math.max(sequence, row.sequence);
    if (row.event.type === ComputerTurnEventType.Started) {
      started.add(turnData.parse(row.event.data).turnId);
    }
  }
  return { turnIds: started, sequence };
}

/** Finish the closed turn only after ruling out a later Computer start. */
async function appendTerminal(batch: InputBatch, turnId: string,
  status: typeof TurnStatus.Completed | typeof TurnStatus.Failed, allowStarted: boolean)
{
  const { options, conversationId, assistantId, writer, assistant } = batch;
  const subject = `conversation-${conversationId}`;
  const id = failureId(conversationId, turnId);
  for (let attempt = 0; attempt < terminalAttempts; attempt++) {
    if (writer.saved.ended.has(turnId))
      return;
    if (writer.saved.starts.has(turnId) && !allowStarted)
      return;
    if (!allowStarted) {
      writer.computerStarts ??= await computerStarts(options, assistantId);
      if (writer.computerStarts.turnIds.has(turnId))
        return;
      const currentSequence = await options.store.head(`computer-${assistantId}`, Infinity);
      if (currentSequence !== writer.computerStarts.sequence) {
        // Retry with a fresh computer history before deciding that a turn never started.
        throw new Error('Close cleanup changed; retrying');
      }
    }
    const data = status === TurnStatus.Completed
      ? { conversationId, turnId }
      : { conversationId, turnId, reason: TurnStopReason.ConversationClosed };
    const type = status === TurnStatus.Completed
      ? ComputerReportType.TurnCompleted : ComputerReportType.TurnFailed;
    const event = serverEvent({
      id, commandId: id, type, subject, silo: options.silo,
      principal: { kind: PrincipalKind.System, id: closeCleanupPrincipal },
      data,
    });
    const result = await options.store.append({ expectedSequence: writer.sequence,
      historyChecked: true, event });
    if (result.status === AppendStatus.Appended) {
      writer.sequence++;
      writer.saved.ended.add(turnId);
      if (status === TurnStatus.Failed)
        writer.saved.cancelled.add(turnId);
      return;
    }
    if (result.status !== AppendStatus.Rejected)
      throw new Error('Close cleanup unavailable');
    // Read fresh history after a concurrent append before another conditional write.
    writer.rows = await chatHistory(options.store, options.silo, conversationId);
    writer.saved = savedTurns(writer.rows, assistant);
    writer.sequence = conversationSequence(writer.rows, conversationId);
    delete writer.computerStarts;
  }
  throw new Error('Close cleanup changed; retrying');
}

/** Refresh the recorded endings before issuing another Computer command. */
async function refreshClosedTurns(options: Options, assistantId: string, closed: Set<string>)
{
  const lifecycle = await history(options.store, `computer-${assistantId}`);
  for (const saved of lifecycle) {
    if (saved.event.type === ComputerTurnEventType.Closed) {
      closed.add(turnData.parse(saved.event.data).turnId);
    }
  }
}

/** Close missing Computer outcomes after checking the latest saved lifecycle. */
export async function recoverTerminalTurns(options: Options, recovery: TurnRecovery,
  maxActions = Infinity, deadline = Infinity)
{
  const { computerId, assistantId, conversationId, rows, closed, started,
    turnComputers, lostTurns, privateStarted } = recovery;
  // Recover a server crash between the agent report and the separate computer event.
  let refreshed = false;
  let actions = 0;
  const exited = privateExits(rows, turnComputers);
  for (const row of rows) {
    if (!recoverableTerminal(row, started, lostTurns, privateStarted, exited))
      continue;
    const terminal = turnData.parse(row.event.data);
    if (closed.has(terminal.turnId))
      continue;
    if (actions >= maxActions || performance.now() >= deadline)
      return false;
    if (!refreshed) {
      await refreshClosedTurns(options, assistantId, closed);
      refreshed = true;
    }
    if (closed.has(terminal.turnId))
      continue;
    const completed = row.event.type === ComputerReportType.TurnCompleted;
    const status = completed ? TurnStatus.Completed : TurnStatus.Failed;
    const boundComputer = turnComputers?.get(terminal.turnId) ?? computerId;
    await turnCommand(options.store, { silo: options.silo, computerId: boundComputer, assistantId },
      { conversationId, turnId: terminal.turnId, status });
    closed.add(terminal.turnId);
    actions++;
  }
  return true;
}

/** Complete one posted input, or keep it pending while a private process is running. */
async function settleClosedInput(batch: InputBatch, turnId: string): Promise<CleanupDecision>
{
  const { writer, assistant } = batch;
  const saved = writer.saved;
  const admitted = saved.starts.has(turnId) || assistant.started.has(turnId);
  if (!admitted) {
    if (!saved.ended.has(turnId)) {
      await appendTerminal(batch, turnId, TurnStatus.Failed, false);
    }
    return { pending: false, stop: false };
  }
  // Keep cleanup open until the supervisor confirms exit or this computer is known lost.
  const waitingForPrivateExit = assistant.privateStarted.has(turnId)
    && !saved.exited.has(turnId) && !assistant.lostTurns.has(turnId);
  if (waitingForPrivateExit)
    return { pending: true, stop: true };
  const unsettledCancellation = saved.cancelled.has(turnId) &&
    assistant.started.has(turnId) && !assistant.closed.has(turnId);
  if (saved.ended.has(turnId) && !unsettledCancellation) {
    return { pending: !assistant.closed.has(turnId), stop: false };
  }
  const savedStatus = assistant.closedStatuses.get(turnId);
  if (savedStatus) {
    await appendTerminal(batch, turnId, savedStatus, true);
    return { pending: !assistant.closed.has(turnId), stop: false };
  }
  if (assistant.lostTurns.has(turnId) || saved.exited.has(turnId)) {
    await appendTerminal(batch, turnId, TurnStatus.Failed, true);
    return { pending: !assistant.closed.has(turnId), stop: false };
  }
  return { pending: true, stop: true };
}

/** Ask the original bridge to stop the turn and limit repeats on that connection. */
async function sendCloseStop(batch: InputBatch, turnId: string, link: Link | undefined)
{
  const { conversationId, assistantId, assistant, refused, connection } = batch;
  // A suspended or replaced computer must never be woken just to deliver Stop.
  const current = assistant.current;
  if (current?.type !== computerReady)
    return link;
  const computerId = computerData.parse(current.data).computerId;
  const turnComputer = assistant.turnComputers.get(turnId);
  if ((turnComputer && turnComputer !== computerId) || refused.has(computerId))
    return link;
  const readyLink = link ?? await connection(computerId, assistantId);
  const stopKey = `close:${turnId}`;
  const now = performance.now();
  const lastStop = readyLink.sentStops.get(stopKey) ?? -Infinity;
  if (now - lastStop < stopRetryDelayMs)
    return readyLink;
  readyLink.sentStops.set(stopKey, now);
  readyLink.socket.send(JSON.stringify({ type: stopFrame, turnId, conversationId,
    reason: TurnStopReason.ConversationClosed }));
  return readyLink;
}

type InputBatch = {
  options: Options;
  conversationId: string;
  assistantId: string;
  assistant: Assistant;
  refused: Set<string>;
  connection: (computerId: string, assistantId: string) => Promise<Link>;
  writer: CleanupWriter;
  cursor: CloseCleanupCursor | undefined;
  deadline: number;
};

/** Leave time and one operation for recovery when there are many pending messages. */
async function visitClosedInputs(batch: InputBatch)
{
  const inputs = postedInputs(batch.writer.rows);
  let inputPending = batch.cursor?.pending ?? false;
  let link: Link | undefined;
  let visited = 0;
  let nextIndex = batch.cursor?.index ?? 0;
  if (nextIndex >= inputs.length)
    nextIndex = 0;
  // Leave one action in every pass for a missing computer ending.
  while (nextIndex < inputs.length && visited < recoveryItemLimit - 1
    && performance.now() < batch.deadline) {
    const input = inputs[nextIndex];
    if (!input)
      break;
    const turnId = input.event.id;
    const decision = await settleClosedInput(batch, turnId);
    if (decision.pending)
      inputPending = true;
    if (decision.stop) {
      link = await sendCloseStop(batch, turnId, link);
    }
    visited++;
    nextIndex++;
  }
  return { inputPending, link, visited, nextIndex, moreInputs: nextIndex < inputs.length };
}

/** Process one bounded page and return a cursor when more inputs still need attention. */
export async function cleanClosedConversation(options: Options, chat: ClosedChat,
  refused: Set<string>, connection: InputBatch['connection'], cursor?: CloseCleanupCursor)
{
  const { conversationId, assistantId, rows, assistant } = chat;
  const writer: CleanupWriter = { rows, saved: savedTurns(rows, assistant),
    sequence: conversationSequence(rows, conversationId) };
  const currentComputer = assistant.current
    ? computerData.parse(assistant.current.data).computerId : undefined;
  const deadline = performance.now() + recoveryTimeLimitMs;
  const batch = { options, conversationId, assistantId, assistant, refused, connection,
    writer, cursor, deadline };
  const progress = await visitClosedInputs(batch);
  const remainingActions = recoveryItemLimit - progress.visited;
  const recovery = {
    computerId: currentComputer ?? noCurrentComputer, assistantId, conversationId, rows: writer.rows,
    closed: assistant.closed, started: assistant.started, turnComputers: assistant.turnComputers,
    lostTurns: assistant.lostTurns, privateStarted: assistant.privateStarted,
  };
  const recovered = await recoverTerminalTurns(options, recovery, remainingActions, deadline);
  const pending = progress.inputPending || progress.moreInputs || !recovered;
  const nextCursor = { index: progress.moreInputs ? progress.nextIndex : 0,
    pending: progress.moreInputs ? progress.inputPending : false };
  const result = { pending, retry: pending, cursor: nextCursor };
  if (progress.link)
    return { ...result, connectionId: progress.link.connectionId };
  return result;
}
