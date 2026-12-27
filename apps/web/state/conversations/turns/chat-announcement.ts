/** @file Announce new tool activity without repeating past actions on a history refresh. */

import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { isActiveTurn, isAgentTurn } from './chat-state';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { ToolStatus, TurnAuthor, unnamedTool, type Turn } from './chat-state.types';

/** Announce live tool changes only after the conversation has caught up. */
export function toolTransitionAnnouncement(
  added: boolean,
  conversationReady: boolean,
  row: ChatRow,
  turns: Turn[],
): string
{
  if (!added || !conversationReady)
    return '';
  if (row.type !== ConversationEvent.ToolStarted && row.type !== ConversationEvent.ToolFinished) {
    return '';
  }
  const activeTurn = findActiveAgentTurn(turns, row.data.turnId);
  if (!activeTurn)
    return '';
  const toolName = findToolName(activeTurn, row);
  const callNumber = findToolCallNumber(activeTurn, row.data.callId);
  if (row.type === ConversationEvent.ToolStarted) {
    if (callNumber)
      return `${toolName} call ${callNumber} started.`;
    return `${toolName} started.`;
  }
  return finishedToolAnnouncement(toolName, callNumber, row.data.status);
}

/** Ignore tool changes for finished or unrelated turns. */
function findActiveAgentTurn(turns: Turn[], turnId: string | undefined): Turn | undefined
{
  if (!turnId)
    return undefined;
  for (const turn of turns) {
    if (turn.id === turnId && isAgentTurn(turn) && isActiveTurn(turn))
      return turn;
  }
  return undefined;
}

/** Use the saved tool label when the latest event omits the name. */
function findToolName(turn: Turn, row: ChatRow): string
{
  if (row.data.toolName)
    return row.data.toolName;
  if (!row.data.callId)
    return unnamedTool;
  for (const tool of turn.tools) {
    if (tool.callId === row.data.callId)
      return tool.label;
  }
  return unnamedTool;
}

/** Number calls within the turn while skipping records without a call id. */
function findToolCallNumber(turn: Turn, callId: string | undefined): number | undefined
{
  if (!callId)
    return undefined;
  let callNumber = 0;
  for (const tool of turn.tools) {
    if (!tool.callId)
      continue;
    callNumber += 1;
    if (tool.callId === callId)
      return callNumber;
  }
  return undefined;
}

/** Distinguish a reported result from a call that ended without one. */
function finishedToolAnnouncement(
  toolName: string,
  callNumber: number | undefined,
  status: string | undefined,
): string
{
  const callLabel = callNumber ? `${toolName} call ${callNumber}` : toolName;
  if (status === ToolStatus.Completed)
    return `${callLabel} completed.`;
  if (status === ToolStatus.Failed)
    return `${callLabel} failed.`;
  return `${callLabel} finished without a reported result.`;
}

/** Identify the speaker for a reader navigating between transcript messages. */
export function turnLabel(author: TurnAuthor): string
{
  if (author === TurnAuthor.Assistant)
    return 'Agent reply';
  if (author === TurnAuthor.You)
    return 'Your message';
  return 'Message';
}
