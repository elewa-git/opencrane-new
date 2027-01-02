/** @file Read turn history to decide which requests still need an ending after a chat closes. */
import { z } from 'zod';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { ChatRows } from '@opencrane/conversations-bridge/input/types';
import type { Assistant, SavedTurns } from './closure-history.types.ts';

/** Read only the turn id when an ending or private exit has no other fields in common. */
export const turnData = z.object({ turnId: z.string() });
const postedAuthor = z.object({ authorKind: messagePostedDataSchema.shape.authorKind });

/** Count either saved ending so recovery cannot append a second one. */
function terminalTurns(rows: ChatRows) {
  const ended = new Set<string>();
  for (const row of rows) {
    if (row.event.type === 'agent.turn_completed' || row.event.type === 'agent.turn_failed') {
      ended.add(turnData.parse(row.event.data).turnId);
    }
  }
  return ended;
}

/** A cancellation from cleanup may still need a computer ending. */
function cleanupFailures(rows: ChatRows) {
  const cancelled = new Set<string>();
  for (const row of rows) {
    if (row.event.type !== 'agent.turn_failed' ||
        row.event.principal?.id !== 'close-cleanup') continue;
    cancelled.add(turnData.parse(row.event.data).turnId);
  }
  return cancelled;
}

/** A reported start rules out treating that turn as queued. */
function reportedStarts(rows: ChatRows) {
  const started = new Set<string>();
  for (const row of rows) {
    if (row.event.type === 'agent.turn_started') {
      started.add(turnData.parse(row.event.data).turnId);
    }
  }
  return started;
}

/** Accept an exit only from the bridge and the computer that started the turn. */
export function privateExits(rows: ChatRows, turnComputers?: Map<string, string>) {
  const exited = new Set<string>();
  for (const row of rows) {
    if (row.event.type !== 'agent.private_exited' || row.event.source !== 'computer-bridge') {
      continue;
    }
    const turnId = turnData.parse(row.event.data).turnId;
    const originalComputer = turnComputers?.get(turnId);
    if (originalComputer && row.event.report?.computerId === originalComputer) exited.add(turnId);
  }
  return exited;
}

/** Visit requests from people in their original order. */
export function postedInputs(rows: ChatRows)
{
  /** Ignore assistant messages and background activity. */
  function isPosted(row: ChatRows[number])
  {
    if (row.event.type !== ConversationEventType.MessagePosted)
      return false;
    const author = postedAuthor.parse(row.event.data);
    return author.authorKind === PrincipalKind.Human;
  }
  return rows.filter(isPosted);
}

/** Keep starts and cancellations distinct from a confirmed private exit. */
export function savedTurns(rows: ChatRows, assistant: Assistant): SavedTurns {
  return { ended: terminalTurns(rows), cancelled: cleanupFailures(rows),
    starts: reportedStarts(rows), exited: privateExits(rows, assistant.turnComputers) };
}

/** Exclude membership events when finding the position for a chat append. */
export function conversationSequence(rows: ChatRows, conversationId: string) {
  const subject = `conversation-${conversationId}`;
  let sequence = 0;
  for (const row of rows) {
    if (row.event.subject === subject) sequence = Math.max(sequence, row.sequence);
  }
  return sequence;
}

/** Wait for a private process to exit or its computer to be lost before closing. */
export function recoverableTerminal(row: ChatRows[number], started: Set<string> | undefined,
  lostTurns: Set<string> | undefined, privateStarted: Set<string> | undefined,
  exited: Set<string>) {
  if (row.event.type !== 'agent.turn_completed' && row.event.type !== 'agent.turn_failed') {
    return false;
  }
  const turnId = turnData.parse(row.event.data).turnId;
  if (started && !started.has(turnId)) return false;
  if (privateStarted?.has(turnId) && !exited.has(turnId) && !lostTurns?.has(turnId)) {
    return false;
  }
  if (row.event.principal?.id === 'close-cleanup'
    && !lostTurns?.has(turnId) && !exited.has(turnId)) return false;
  return true;
}
