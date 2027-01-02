/** @file Build the visible transcript and file list from the recorded conversation rows. */

import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { conversationStatusSchema } from '@opencrane/protocol-conversations/modes';

import { fileRefusalWords } from '../../files/file-refusal-words.ts';
import { rejectedScreenshot, uploadedFile } from '../../files/records/saved-upload.ts';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { SessionWaitReason } from '../progress/chat-session-status.types.ts';
import { SessionExecutionMode } from '../session-mode.types.ts';
import { markRunningCallsUnconfirmed, updateTurnTools } from './activity/turn-tools.ts';
import {
  ToolStatus, TurnAuthor, TurnReason, TurnState, type Turn, type ToolActivityRecord,
} from './chat-state.types.ts';
import { failedReply, incompleteReply } from './turn-failure.ts';

const missingTurnId = '';
const noConfirmation = '';
const emptyText = '';
const removedFile = 'deleted';
const normalColdStartSeconds = 15;

/** Show maintenance only after startup has taken longer than usual without a ready service. */
export function shouldShowMaintenance(
  waiting: string, waitSeconds: number, dispatcherReady: boolean,
): boolean
{
  return waiting === SessionWaitReason.Starting && waitSeconds >= normalColdStartSeconds
    && !dispatcherReady;
}

/** Detect changes to the visible text, files, tool count or state of a turn. */
export function turnContent(turn: Turn): string
{
  return turn.text + turn.state + turn.files.join() + turn.tools.length;
}

/** Explain how a reply finished and whether the reader still has a partial answer. */
export function turnOutcome(turn: Turn): string
{
  if (turn.state === TurnState.Failed && turn.reason === TurnReason.ModelAccessRefused) {
    return 'You no longer have access to this model. Ask an admin.';
  }
  if (turn.state === TurnState.Stopping)
    return 'Stopping…';
  if (turn.state === TurnState.Done)
    return 'Done';
  if (turn.state === TurnState.Stopped && turn.budgetStop && !turn.text) {
    return 'Stopped · nothing was repeated';
  }
  if (!turn.text)
    return "Didn't complete · nothing was repeated";
  if (turn.state === TurnState.Stopped)
    return 'Stopped · partial reply kept';
  return 'Reply did not complete · partial reply kept';
}
/** Choose a symbol for a reply that did not finish normally. */
export function turnStatusIcon(turn: Turn): string
{
  if (turn.state === TurnState.Lost)
    return TurnState.Failed;
  if (turn.state === TurnState.Stopping)
    return TurnState.Working;
  return turn.state;
}

/** Translate the latest turn state into the status shown in the chat list. */
export function conversationStatus(state: Turn['state'] | undefined): ChatConversation['status']
{
  if (state === TurnState.Stopping)
    return TurnState.Working;
  return state ?? conversationStatusSchema.enum.Open;
}

/** Collect only assistant replies when showing session status or listing generated files. */
export function isAgentTurn(turn: Turn): boolean
{
  return turn.author === TurnAuthor.Assistant;
}

/** Keep the assistant busy while its reply is still running or stopping. */
export function isActiveTurn(turn: Turn): boolean
{
  return isAgentTurn(turn) && (turn.state === TurnState.Working || turn.state === TurnState.Stopping);
}

/** Detect a close received before the conversation list was refreshed. */
function closedConversation(row: ChatRow): boolean
{
  return row.type === ConversationEvent.Closed;
}

/** Recognise a saved closure from either the chat list or the transcript. */
export function hasSavedClose(conversation: ChatConversation | undefined, rows: ChatRow[]): boolean
{
  return conversation?.status === conversationStatusSchema.enum.Closed
    || rows.some(closedConversation);
}

/** Find the turns with saved spending stops when loading a conversation. */
export function budgetStoppedTurnIds(turns: Turn[]): string[]
{
  const stopped: string[] = [];
  for (const turn of turns) {
    if (turn.budgetStop)
      stopped.push(turn.id);
  }
  return stopped;
}

/** Announce the first budget stop for each turn only once. */
export function shouldAnnounceBudgetStop(row: ChatRow, readTurns: () => Turn[]): boolean
{
  if (!isBudgetStop(row))
    return false;
  const turnId = row.data.turnId ?? missingTurnId;
  // Check before adding a row so the same stop gets one spoken notice.
  for (const turn of readTurns()) {
    if (turn.id === turnId && turn.budgetStop)
      return false;
  }
  return true;
}

/** Check whether the latest assistant failure coincides with a computer loss. */
export function recoveredLostTurn(recovered: boolean, lostAt: string, turns: Turn[]): boolean
{
  if (!recovered || !lostAt)
    return false;
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    if (!isAgentTurn(turn))
      continue;
    if (turn.state !== TurnState.Lost && turn.state !== TurnState.Failed)
      return false;
    return Boolean(turn.endedAt && Date.parse(turn.endedAt) >= Date.parse(lostAt));
  }
  return false;
}

/** Find the most recent completed reply when checking progress. */
export function lastConfirmedTurnAt(turns: Turn[]): string
{
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    if (isAgentTurn(turn) && turn.state === TurnState.Done)
      return turn.endedAt ?? noConfirmation;
  }
  return '';
}

/** Recognise a spending limit in either a saved decision or a stop request. */
export function isBudgetStop(row: ChatRow): boolean
{
  if (row.type === ConversationEvent.DecisionRecorded)
    return row.data.reason === TurnReason.BudgetExhausted;
  return row.type === ConversationEvent.StopRequested && row.data.reason === TurnReason.BudgetStop;
}

/** Find the selected activity in the latest visible records. */
export function findToolRecord(
  records: ToolActivityRecord[], recordId: string,
): ToolActivityRecord | undefined
{
  for (const record of records) {
    if (record.id === recordId)
      return record;
  }
  return undefined;
}

/** Keep the highlight only while its activity remains visible. */
export function hasHighlightedTool(records: ToolActivityRecord[], highlightedId: string): boolean
{
  for (const record of records) {
    if (record.id === highlightedId)
      return true;
  }
  return false;
}

/** Keep reply outcomes distinct from computer commands in the details panel. */
export function toolKind(record: ToolActivityRecord): string
{
  if (record.nativeRequestId)
    return 'Native consent request';
  if (record.callId)
    return 'Governed tool call';
  if (record.label === failedReply || record.label === incompleteReply) {
    return 'Agent run';
  }
  return 'Computer command';
}

/** Describe the recorded tool outcome without assuming every call finished. */
export function toolActivityResult(record: ToolActivityRecord): string
{
  if (record.nativeRequestId) {
    return 'Unsupported native consent · No gateway permission was granted.';
  }
  if (record.command)
    return record.detail;
  if (record.status === ToolStatus.Running)
    return 'Running · The call has not finished.';
  if (record.status === ToolStatus.Unconfirmed) {
    return 'No finish report was received before the turn ended.';
  }
  if (record.status === ToolStatus.Completed)
    return 'Call completed';
  if (record.status === ToolStatus.Finished)
    return 'Call finished';
  if (record.status === ToolStatus.Failed)
    return 'Call failed';
  if (record.failed)
    return `Failed · ${record.detail}`;
  return `Completed · ${record.detail}`;
}

/** Distinguish a call status from the result of a command. */
export function toolActivityResultLabel(record: ToolActivityRecord): string
{
  if (record.callId)
    return 'Call status';
  return 'Result';
}

/** Build turns from saved rows. A stop request waits for a report that ends the turn. */
export function transcript(
  rows: ChatRow[],
  memberId: string,
  stoppingTurnId = missingTurnId,
  pendingAttachmentIds?: string[],
): Turn[]
{
  const turns: Turn[] = [];
  const agents = new Map<string, Turn>();
  const messages = new Map<string, Map<string, string>>();
  const seen = new Set<string>();
  const lostOutput = new Set<string>();
  const { uploads, referenced } = messageAttachments(rows, pendingAttachmentIds);
  for (const row of rows) {
    if (seen.has(row.id))
      continue;
    seen.add(row.id);
    if (addStandaloneTurn(row, memberId, turns, referenced))
      continue;
    const data = row.data;
    if (row.type === ConversationEvent.Posted) {
      const files = filesForMessage(data.attachmentIds, uploads);
      const author = data.authorId === memberId ? TurnAuthor.You : TurnAuthor.Participant;
      const message: Turn = {
        id: row.id, author, text: data.text ?? emptyText, time: row.time,
        state: TurnState.Done, tools: [], files,
      };
      turns.push(message);
      const agent: Turn = {
        id: row.id, author: TurnAuthor.Assistant, text: emptyText, time: row.time,
        state: TurnState.Working, tools: [], files: [],
      };
      turns.push(agent);
      agents.set(row.id, agent);
      messages.set(row.id, new Map<string, string>());
      continue;
    }
    const turn = agents.get(data.turnId ?? missingTurnId);
    if (!turn)
      continue;
    if (skipStoppedTurnRow(turn, row))
      continue;
    if (row.type === ConversationEvent.StopRequested) {
      recordStopRequest(turn, row);
      continue;
    }
    if (row.type === ConversationEvent.DecisionRecorded && data.reason === TurnReason.BudgetExhausted) {
      turn.budgetStop = TurnReason.BudgetExhausted;
      if (!turn.executionMode)
        setBudgetStopState(turn, row.time);
    }
    updateTurn(turn, row, messages.get(turn.id)!, lostOutput);
  }
  markStoppingTurn(turns, stoppingTurnId);
  return turns;
}

/** Match uploaded paths to files referenced by messages and pending drafts. */
function messageAttachments(rows: ChatRow[], pendingIds?: string[])
{
  const uploads = new Map<string, string>();
  const referenced = new Set(pendingIds);
  for (const row of rows) {
    const file = uploadedFile(row);
    if (file && !row.data.turnId && !file.screenshot)
      uploads.set(file.fileId, file.path);
    if (row.type !== ConversationEvent.Posted)
      continue;
    for (const fileId of row.data.attachmentIds ?? [])
      referenced.add(fileId);
  }
  return { uploads, referenced };
}

/** Keep the message attachment order and omit files without a known path. */
function filesForMessage(ids: string[] | undefined, uploads: Map<string, string>): string[]
{
  const files: string[] = [];
  for (const fileId of ids ?? []) {
    const path = uploads.get(fileId);
    if (path)
      files.push(path);
  }
  return files;
}

/** Keep the first end report but ignore further output for a stopped turn. */
function skipStoppedTurnRow(turn: Turn, row: ChatRow): boolean
{
  if (turn.state !== TurnState.Stopped)
    return false;
  if (turn.budgetStop && !turn.stopRequested && row.type === ConversationEvent.StopRequested
    && row.data.reason === TurnReason.BudgetStop) {
    turn.stopRequested = true;
    turn.endedAt = row.time;
  }
  // Keep the first end report apart from the time queued work was stopped.
  if (turn.budgetStop && !turn.endReportedAt && (row.type === ConversationEvent.TurnFailed
    || row.type === ConversationEvent.TurnCompleted)) {
    turn.endReportedAt = row.time;
    if (!turn.stopRequested)
      turn.endedAt = row.time;
  }
  return true;
}

/** Freeze the visible reply and record a spending stop when applicable. */
function recordStopRequest(turn: Turn, row: ChatRow): void
{
  turn.stopRequested = true;
  if (row.data.reason !== TurnReason.BudgetStop)
    return;
  turn.budgetStop = TurnReason.BudgetExhausted;
  setBudgetStopState(turn, row.time);
}

/** Stop queued work immediately and wait for the end report on started work. */
function setBudgetStopState(turn: Turn, time: string): void
{
  if (turn.state !== TurnState.Working)
    return;
  if (turn.executionMode) {
    turn.state = TurnState.Stopping;
    return;
  }
  // End queued work as soon as its saved budget stop arrives.
  turn.state = TurnState.Stopped;
  turn.endedAt = time;
}

/** Show a separate row for an unattached file or a rejected screenshot. */
function addStandaloneTurn(
  row: ChatRow, memberId: string, turns: Turn[], referenced: Set<string>,
): boolean
{
  const file = uploadedFile(row);
  if (file) {
    if (row.data.turnId || referenced.has(file.fileId))
      return true;
    const author = file.uploadedBy === memberId ? TurnAuthor.You : TurnAuthor.Participant;
    const standalone: Turn = {
      id: row.id, author, text: emptyText, time: row.time,
      state: TurnState.Done, tools: [], files: [file.path],
    };
    turns.push(standalone);
    return true;
  }
  const rejected = rejectedScreenshotTurn(row, memberId);
  if (!rejected)
    return false;
  turns.push(rejected);
  return true;
}

/** Mark a running reply while the local stop request is pending. */
function markStoppingTurn(turns: Turn[], stoppingTurnId: string): void
{
  if (!stoppingTurnId)
    return;
  for (const turn of turns) {
    if (turn.id === stoppingTurnId && turn.state === TurnState.Working) {
      turn.state = TurnState.Stopping;
    }
  }
}

/** Apply one saved change to its turn and the associated tools and files. */
function updateTurn(turn: Turn, row: ChatRow, parts: Map<string, string>,
  lostOutput: Set<string>): void
{
  updateTurnOutcome(turn, row, lostOutput);
  updateTurnTools(turn, row);
  if (row.type === ConversationEvent.FileChanged)
    addAvailableFile(turn, row);
  updateTurnText(turn, row, parts);
}

/** Reconcile start and end reports with stop requests and lost output. */
function updateTurnOutcome(turn: Turn, row: ChatRow, lostOutput: Set<string>): void
{
  if (row.type === ConversationEvent.TurnStarted) {
    turn.executionMode = row.data['executionMode'] === SessionExecutionMode.restricted
      ? SessionExecutionMode.restricted
      : SessionExecutionMode.memory_free;
    return;
  }
  // Keep output marked as lost incomplete, even if its marker arrives after completion.
  if (row.type === ConversationEvent.OutputLost) {
    lostOutput.add(row.data.turnId ?? missingTurnId);
    turn.state = TurnState.Lost;
    turn.endedAt = row.time;
    markRunningCallsUnconfirmed(turn);
    return;
  }
  if (row.type === ConversationEvent.TurnFailed) {
    const stopRequested = turn.stopRequested || turn.state === TurnState.Stopping;
    // Keep older saved interruptions readable; newer reports name Stop separately.
    const stoppedReason = row.data.reason === TurnReason.StopInterrupted
      || row.data.reason === TurnReason.BridgeInterrupted;
    turn.state = stopRequested && stoppedReason ? TurnState.Stopped : TurnState.Failed;
    turn.endedAt = row.time;
    turn.endReportedAt = row.time;
    markRunningCallsUnconfirmed(turn);
    if (row.data.reason)
      turn.reason = row.data.reason;
    return;
  }
  if (row.type === ConversationEvent.TurnCompleted) {
    turn.state = lostOutput.has(turn.id) ? TurnState.Lost : TurnState.Done;
    turn.endedAt = row.time;
    turn.endReportedAt = row.time;
    markRunningCallsUnconfirmed(turn);
  }
}

/** Join streamed text by message and keep the partial reply when stopped. */
function updateTurnText(turn: Turn, row: ChatRow, parts: Map<string, string>): void
{
  if (row.type !== ConversationEvent.MessagePart && row.type !== ConversationEvent.AssistantMessage)
    return;
  // Keep the text at the saved stop request, even when the bridge later reports more output.
  if (turn.stopRequested)
    return;
  const messageId = row.data.messageId ?? row.id;
  let text = row.data.text ?? emptyText;
  if (row.type === ConversationEvent.MessagePart) {
    text = `${parts.get(messageId) ?? emptyText}${text}`;
  }
  parts.set(messageId, text);
  turn.text = [...parts.values()].join('\n\n');
}

/** Show the new file or explain its refusal without listing a deleted file. */
function addAvailableFile(turn: Turn, row: ChatRow): void
{
  const data = row.data;
  if (data.reason) {
    const refusal = { id: row.id, label: 'File not published',
      detail: fileRefusalWords(data.reason), failed: true, time: row.time };
    turn.tools.push(refusal);
    return;
  }
  if (!data.path || data['changeType'] === removedFile)
    return;
  turn.files.push(data.path);
}

/** Show a rejected screenshot without including an attachment. */
function rejectedScreenshotTurn(row: ChatRow, memberId: string): Turn | undefined
{
  const rejected = rejectedScreenshot(row);
  if (!rejected)
    return undefined;
  return {
    id: row.id,
    author: rejected.uploadedBy === memberId ? TurnAuthor.You : TurnAuthor.Participant,
    text: '',
    time: row.time,
    state: TurnState.Done,
    tools: [],
    files: [],
    screenshotRejected: true,
  };
}
