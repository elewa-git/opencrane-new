/** @file Build the visible transcript and file list from the recorded conversation rows. */

import { z } from 'zod';
import { SessionExecutionMode } from '../session-mode.types.ts';
import { TurnAuthor, type Turn, type ToolActivityRecord } from './chat-state.types.ts';
import { failedReply, failedTurnActivity, incompleteReply } from './turn-failure.ts';
import { fileRefusalWords } from '../../files/file-refusal-words.ts';
import type { ChatConversation, ChatRow } from '@opencrane/protocol';
import { fileUploadReceiptSchema } from '@opencrane/protocol-record-receipts';

const normalColdStartSeconds = 15;

/** Show maintenance only after startup has taken longer than usual without a ready service. */
export function shouldShowMaintenance(
  waiting: string, waitSeconds: number, dispatcherReady: boolean,
): boolean {
  return waiting === 'starting' && waitSeconds >= normalColdStartSeconds
    && !dispatcherReady;
}

/** Detect changes to the visible text, files, tool count or state of a turn. */
export function turnContent(turn: Turn): string {
  return turn.text + turn.state + turn.files.join() + turn.tools.length;
}

/** Explain how a reply finished and whether the reader still has a partial answer. */
export function turnOutcome(turn: Turn): string {
  if (turn.state === 'failed' && turn.reason === 'model_access_refused') {
    return 'You no longer have access to this model. Ask an admin.';
  }
  if (turn.state === 'stopping') return 'Stopping…';
  if (turn.state === 'done') return 'Done';
  if (turn.state === 'stopped' && turn.budgetStop && !turn.text) {
    return 'Stopped · nothing was repeated';
  }
  if (!turn.text) return "Didn't complete · nothing was repeated";
  if (turn.state === 'stopped') return 'Stopped · partial reply kept';
  return 'Reply did not complete · partial reply kept';
}
/** Choose a symbol for a reply that did not finish normally. */
export function turnStatusIcon(turn: Turn): string {
  if (turn.state === 'lost') return 'failed';
  if (turn.state === 'stopping') return 'working';
  return turn.state;
}

/** Translate the latest turn state into the status shown in the chat list. */
export function conversationStatus(state: Turn['state'] | undefined): ChatConversation['status'] {
  if (state === 'stopping') return 'working';
  return state ?? 'open';
}

/** Collect only assistant replies when showing session status or listing generated files. */
export function isAgentTurn(turn: Turn): boolean
{
  return turn.author === TurnAuthor.Assistant;
}

/** Keep the assistant busy while its reply is still running or stopping. */
export function isActiveTurn(turn: Turn): boolean {
  return isAgentTurn(turn) && (turn.state === 'working' || turn.state === 'stopping');
}

/** Recognise a saved closure from either the chat list or the transcript. */
export function hasSavedClose(conversation: ChatConversation | undefined, rows: ChatRow[]): boolean {
  return conversation?.status === 'closed'
    || rows.some(row => row.type === 'conversation.closed');
}

/** Find the turns with saved spending stops when loading a conversation. */
export function budgetStoppedTurnIds(turns: Turn[]): string[] {
  const stopped: string[] = [];
  for (const turn of turns) {
    if (turn.budgetStop) stopped.push(turn.id);
  }
  return stopped;
}

/** Announce the first budget stop for each turn only once. */
export function shouldAnnounceBudgetStop(row: ChatRow, readTurns: () => Turn[]): boolean {
  if (!isBudgetStop(row)) return false;
  const turnId = row.data.turnId ?? '';
  // Check before adding a row so the same stop gets one spoken notice.
  for (const turn of readTurns()) {
    if (turn.id === turnId && turn.budgetStop) return false;
  }
  return true;
}

/** Check whether the latest assistant failure coincides with a computer loss. */
export function recoveredLostTurn(recovered: boolean, lostAt: string, turns: Turn[]): boolean {
  if (!recovered || !lostAt) return false;
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    if (!isAgentTurn(turn)) continue;
    if (turn.state !== 'lost' && turn.state !== 'failed') return false;
    return Boolean(turn.endedAt && Date.parse(turn.endedAt) >= Date.parse(lostAt));
  }
  return false;
}

/** Find the most recent completed reply when checking progress. */
export function lastConfirmedTurnAt(turns: Turn[]): string {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    if (isAgentTurn(turn) && turn.state === 'done') return turn.endedAt ?? '';
  }
  return '';
}

/** Recognise a spending limit in either a saved decision or a stop request. */
export function isBudgetStop(row: ChatRow): boolean {
  if (row.type === 'decision.recorded') return row.data['reason'] === 'budget_exhausted';
  return row.type === 'agent.turn_stop_requested' && row.data['reason'] === 'budget';
}

// Read the same scan result when an upload completes and when the chat reopens.
const uploadReceipt = z.object({
  fileId: z.string(),
  scanWarning: fileUploadReceiptSchema.shape.scanWarning,
});
/** Use the saved scan result to explain a warning on a file upload. */
export type UploadReceipt = z.infer<typeof uploadReceipt>;

/** Keep an uploaded file with the conversation that grants access to it. */
export interface ChatAttachment extends UploadReceipt {
  /** Link the attachment to the message that included it. */
  turnId?: string | undefined;
  /** Fetch the file only in the conversation that owns it. */
  conversationId: string;
  /** Display the name supplied when the file was uploaded. */
  name: string;
  /** Show the file size in bytes. */
  size: number;
  /** Choose the appropriate preview for this media type. */
  mime: string;
  /** Identify who supplied this file. */
  uploadedBy: string;
  /** Keep the capture details when the file came from a computer screen. */
  screenshot?: {
    /** Identify the computer that supplied the image. */
    computerId: string;
    /** Distinguish captures taken before and after a restart. */
    generation: number;
    /** Show when the screen was captured. */
    capturedAt: string;
    /** Use the original width in pixels for the image preview. */
    width: number;
    /** Use the original height in pixels for the image preview. */
    height: number;
  } | undefined;
  /** Open the original file through the conversation. */
  path: string;
  /** Use the text version when the member requests a readable preview. */
  textPath: string;
}

/** Find the selected activity in the latest visible records. */
export function findToolRecord(
  records: ToolActivityRecord[], recordId: string,
): ToolActivityRecord | undefined {
  for (const record of records) {
    if (record.id === recordId) return record;
  }
  return undefined;
}

/** Keep the highlight only while its activity remains visible. */
export function hasHighlightedTool(records: ToolActivityRecord[], highlightedId: string): boolean {
  for (const record of records) {
    if (record.id === highlightedId) return true;
  }
  return false;
}

/** Keep reply outcomes distinct from computer commands in the details panel. */
export function toolKind(record: ToolActivityRecord): string {
  if (record.nativeRequestId) return 'Native consent request';
  if (record.callId) return 'Governed tool call';
  if (record.label === failedReply || record.label === incompleteReply) {
    return 'Agent run';
  }
  return 'Computer command';
}

/** Describe the recorded tool outcome without assuming every call finished. */
export function toolActivityResult(record: ToolActivityRecord): string {
  if (record.nativeRequestId) {
    return 'Unsupported native consent · No gateway permission was granted.';
  }
  if (record.command) return record.detail;
  if (record.status === 'running') return 'Running · The call has not finished.';
  if (record.status === 'unconfirmed') {
    return 'No finish report was received before the turn ended.';
  }
  if (record.status === 'completed') return 'Call completed';
  if (record.status === 'finished') return 'Call finished';
  if (record.status === 'failed') return 'Call failed';
  if (record.failed) return `Failed · ${record.detail}`;
  return `Completed · ${record.detail}`;
}

/** Distinguish a call status from the result of a command. */
export function toolActivityResultLabel(record: ToolActivityRecord): string {
  if (record.callId) return 'Call status';
  return 'Result';
}

/** Build turns from saved rows. A stop request waits for a report that ends the turn. */
export function transcript(
  rows: ChatRow[],
  memberId: string,
  stoppingTurnId = '',
  pendingAttachmentIds?: string[],
): Turn[] {
  const turns: Turn[] = [], agents = new Map<string, Turn>(), messages = new Map<string, Map<string, string>>();
  const seen = new Set<string>();
  const lostOutput = new Set<string>();
  const { uploads, referenced } = messageAttachments(rows, pendingAttachmentIds);
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    if (addStandaloneTurn(row, memberId, turns, referenced)) continue;
    const data = row.data;
    if (row.type === 'message.posted') {
      const files = filesForMessage(data.attachmentIds, uploads);
      turns.push({ id: row.id, author: data.authorId === memberId ? TurnAuthor.You : TurnAuthor.Participant,
        text: data.text ?? '', time: row.time, state: 'done', tools: [], files });
      const agent: Turn = { id: row.id, author: TurnAuthor.Assistant, text: '', time: row.time, state: 'working', tools: [], files: [] };
      turns.push(agent);
      agents.set(row.id, agent);
      messages.set(row.id, new Map<string, string>());
      continue;
    }
    const turn = agents.get(data.turnId ?? '');
    if (!turn) continue;
    if (skipStoppedTurnRow(turn, row)) continue;
    if (row.type === 'agent.turn_stop_requested') {
      recordStopRequest(turn, row);
      continue;
    }
    if (row.type === 'decision.recorded' && data.reason === 'budget_exhausted') {
      turn.budgetStop = 'budget_exhausted';
      if (!turn.executionMode) setBudgetStopState(turn, row.time);
    }
    updateTurn(turn, row, messages.get(turn.id)!, lostOutput);
  }
  markStoppingTurn(turns, stoppingTurnId);
  return turns;
}

/** Match uploaded paths to files referenced by messages and pending drafts. */
function messageAttachments(rows: ChatRow[], pendingIds?: string[]) {
  const uploads = new Map<string, string>();
  const referenced = new Set(pendingIds);
  for (const row of rows) {
    const file = uploadedFile(row);
    if (file && !row.data.turnId && !file.screenshot) uploads.set(file.fileId, file.path);
    if (row.type !== 'message.posted') continue;
    for (const fileId of row.data.attachmentIds ?? []) referenced.add(fileId);
  }
  return { uploads, referenced };
}

/** Keep the message attachment order and omit files without a known path. */
function filesForMessage(ids: string[] | undefined, uploads: Map<string, string>): string[] {
  const files: string[] = [];
  for (const fileId of ids ?? []) {
    const path = uploads.get(fileId);
    if (path) files.push(path);
  }
  return files;
}

/** Keep the first end report but ignore further output for a stopped turn. */
function skipStoppedTurnRow(turn: Turn, row: ChatRow): boolean {
  if (turn.state !== 'stopped') return false;
  if (turn.budgetStop && !turn.stopRequested && row.type === 'agent.turn_stop_requested'
    && row.data.reason === 'budget') {
    turn.stopRequested = true;
    turn.endedAt = row.time;
  }
  // Keep the first end report apart from the time queued work was stopped.
  if (turn.budgetStop && !turn.endReportedAt && (row.type === 'agent.turn_failed'
    || row.type === 'agent.turn_completed')) {
    turn.endReportedAt = row.time;
    if (!turn.stopRequested) turn.endedAt = row.time;
  }
  return true;
}

/** Freeze the visible reply and record a spending stop when applicable. */
function recordStopRequest(turn: Turn, row: ChatRow): void {
  turn.stopRequested = true;
  if (row.data.reason !== 'budget') return;
  turn.budgetStop = 'budget_exhausted';
  setBudgetStopState(turn, row.time);
}

/** Stop queued work immediately and wait for the end report on started work. */
function setBudgetStopState(turn: Turn, time: string): void {
  if (turn.state !== 'working') return;
  if (turn.executionMode) {
    turn.state = 'stopping';
    return;
  }
  // End queued work as soon as its saved budget stop arrives.
  turn.state = 'stopped';
  turn.endedAt = time;
}

/** Show a separate row for an unattached file or a rejected screenshot. */
function addStandaloneTurn(
  row: ChatRow, memberId: string, turns: Turn[], referenced: Set<string>,
): boolean {
  const file = uploadedFile(row);
  if (file) {
    if (row.data.turnId || referenced.has(file.fileId)) return true;
    turns.push({ id: row.id, author: file.uploadedBy === memberId ? TurnAuthor.You : TurnAuthor.Participant,
      text: '', time: row.time, state: 'done', tools: [], files: [file.path] });
    return true;
  }
  const rejected = rejectedScreenshotTurn(row, memberId);
  if (!rejected) return false;
  turns.push(rejected);
  return true;
}

/** Mark a running reply while the local stop request is pending. */
function markStoppingTurn(turns: Turn[], stoppingTurnId: string): void {
  if (!stoppingTurnId) return;
  for (const turn of turns) {
    if (turn.id === stoppingTurnId && turn.state === 'working') {
      turn.state = 'stopping';
    }
  }
}

/** Apply one saved change to its turn and the associated tools and files. */
function updateTurn(turn: Turn, row: ChatRow, parts: Map<string, string>,
  lostOutput: Set<string>): void {
  updateTurnOutcome(turn, row, lostOutput);
  updateTurnTools(turn, row);
  if (row.type === 'agent.file_changed') addAvailableFile(turn, row);
  updateTurnText(turn, row, parts);
}

/** Reconcile start and end reports with stop requests and lost output. */
function updateTurnOutcome(turn: Turn, row: ChatRow, lostOutput: Set<string>): void {
  if (row.type === 'agent.turn_started') {
    turn.executionMode = row.data['executionMode'] === SessionExecutionMode.restricted
      ? SessionExecutionMode.restricted
      : SessionExecutionMode.memory_free;
    return;
  }
  // Keep output marked as lost incomplete, even if its marker arrives after completion.
  if (row.type === 'agent.output_lost') {
    lostOutput.add(row.data.turnId ?? '');
    turn.state = 'lost';
    turn.endedAt = row.time;
    markRunningCallsUnconfirmed(turn);
    return;
  }
  if (row.type === 'agent.turn_failed') {
    const stopRequested = turn.stopRequested || turn.state === 'stopping';
    // Keep older saved interruptions readable; newer reports name Stop separately.
    const stoppedReason = row.data.reason === 'stop_interrupted'
      || row.data.reason === 'bridge_interrupted';
    turn.state = stopRequested && stoppedReason ? 'stopped' : 'failed';
    turn.endedAt = row.time;
    turn.endReportedAt = row.time;
    markRunningCallsUnconfirmed(turn);
    if (row.data.reason) turn.reason = row.data.reason;
    return;
  }
  if (row.type === 'agent.turn_completed') {
    turn.state = lostOutput.has(turn.id) ? 'lost' : 'done';
    turn.endedAt = row.time;
    turn.endReportedAt = row.time;
    markRunningCallsUnconfirmed(turn);
  }
}

/** Avoid reporting unfinished calls as successful when the turn ends. */
function markRunningCallsUnconfirmed(turn: Turn): void {
  for (const tool of turn.tools) {
    if (tool.status !== 'running') continue;
    tool.status = 'unconfirmed';
    tool.detail = 'No finish report was received before the turn ended';
  }
}


/** Explain common command failures without including private command output. */
function commandExitDetail(exitCode: number | undefined): string {
  if (exitCode === 0) return 'Completed';
  if (exitCode === 127) return 'The program is not installed on the computer';
  if (exitCode === 126) return 'The program could not be started';
  if (exitCode === 124 || exitCode === 137) {
    return 'Stopped: took too long or ran out of memory';
  }
  return `Failed (exit code ${exitCode ?? 'unknown'})`;
}

/** Keep the activity list in step with the reports received for this turn. */
function updateTurnTools(turn: Turn, row: ChatRow): void {
  if ((row.type === 'agent.tool_call_started' || row.type === 'agent.tool_call_finished')
    && turn.state !== 'working' && turn.state !== 'stopping') return;
  if (row.type === 'agent.turn_failed') {
    const failure = failedTurnActivity(turn.state, row);
    if (failure) {
      turn.tools.push(failure);
    }
    return;
  }
  if (row.type === 'agent.native_consent_refused') {
    addNativeConsentRefusal(turn, row);
    return;
  }
  if (row.type === 'agent.tool_call_started') {
    const toolName = row.data.toolName ?? 'Tool call';
    const callId = row.data.callId;
    turn.tools.push({
      id: row.id,
      ...(callId ? { callId } : {}),
      label: toolName,
      detail: 'Tool call in progress',
      failed: false,
      status: 'running',
      time: row.time,
    });
    return;
  }
  if (row.type === 'agent.tool_call_finished') {
    finishToolCall(turn, row);
    return;
  }
  if (row.type !== 'agent.command_ran') return;
  const succeeded = row.data.exitCode === 0;
  const label = row.data.activityLabel ?? 'Ran a command';
  const detail = commandExitDetail(row.data.exitCode);
  turn.tools.push({ id: row.id, label, detail, command: true,
    failed: !succeeded, time: row.time,
    ...(row.data.preview ? { preview: row.data.preview } : {}) });
}

/** Record the refused request without implying that a tool was allowed. */
function addNativeConsentRefusal(turn: Turn, row: ChatRow): void {
  const nativeRequestId = row.data.nativeRequestId;
  if (!nativeRequestId) return;
  const refusal: ToolActivityRecord = {
    id: row.id,
    label: 'Unsupported native consent',
    detail: 'No gateway permission was granted.',
    failed: true,
    nativeRequestId,
    turnId: turn.id,
    time: row.time,
  };
  if (row.data.serverName) refusal.serverName = row.data.serverName;
  turn.tools.push(refusal);
}

/** Match a finish report to the original call before displaying its outcome. */
function finishToolCall(turn: Turn, row: ChatRow): void {
  const callId = row.data.callId;
  const tool = callId ? findToolByCallId(turn.tools, callId) : undefined;
  const status = finishedToolStatus(row.data.status);
  const toolName = row.data.toolName ?? tool?.label ?? 'Tool call';
  const detail = finishedToolDetail(status);
  if (tool) {
    tool.label = toolName;
    tool.detail = detail;
    tool.failed = status === 'failed';
    tool.status = status;
    if (row.data.durationMs !== undefined) tool.durationMs = row.data.durationMs;
    return;
  }
  // Keep a finished call visible when history starts after its start event.
  turn.tools.push({
    id: row.id,
    ...(callId ? { callId } : {}),
    label: toolName,
    detail,
    failed: status === 'failed',
    status,
    ...(row.data.durationMs !== undefined ? { durationMs: row.data.durationMs } : {}),
    time: row.time,
  });
}

/** Find the tracked tool call that a report belongs to. */
function findToolByCallId(tools: ToolActivityRecord[], callId: string): ToolActivityRecord | undefined {
  for (const tool of tools) {
    if (tool.callId === callId) return tool;
  }
  return undefined;
}

/** Retain a neutral status when the report gives no definite outcome. */
function finishedToolStatus(status: string | undefined): 'completed' | 'failed' | 'finished' {
  if (status === 'completed') return 'completed';
  if (status === 'failed') return 'failed';
  return 'finished';
}

/** Explain a finished call without assuming that it succeeded. */
function finishedToolDetail(status: 'completed' | 'failed' | 'finished'): string {
  if (status === 'completed') return 'Tool call completed';
  if (status === 'failed') return 'Tool call failed';
  return 'Tool call finished';
}

/** Join streamed text by message and keep the partial reply when stopped. */
function updateTurnText(turn: Turn, row: ChatRow, parts: Map<string, string>): void {
  if (!['agent.message_delta', 'agent.message_completed'].includes(row.type)) return;
  // Keep the text at the saved stop request, even when the bridge later reports more output.
  if (turn.stopRequested) return;
  const messageId = row.data.messageId ?? row.id;
  let text = row.data.text ?? '';
  if (row.type === 'agent.message_delta') {
    text = `${parts.get(messageId) ?? ''}${text}`;
  }
  parts.set(messageId, text);
  turn.text = [...parts.values()].join('\n\n');
}

/** Show the new file or explain its refusal without listing a deleted file. */
function addAvailableFile(turn: Turn, row: ChatRow): void {
  const data = row.data;
  if (data.reason) {
    const refusal = { id: row.id, label: 'File not published',
      detail: fileRefusalWords(data.reason), failed: true, time: row.time };
    turn.tools.push(refusal);
    return;
  }
  if (!data.path || data['changeType'] === 'deleted') return;
  turn.files.push(data.path);
}

const attachment = uploadReceipt.extend({
  turnId: z.string().optional(), conversationId: z.string(), name: z.string(),
  size: z.number(), mime: z.string(), uploadedBy: z.string(), screenshot: z.object({
    computerId: z.string(), generation: z.number(), capturedAt: z.string(), width: z.number(),
    height: z.number(),
  }).optional() });
const rejectedScreenshotSchema = z.object({ fileId: z.string(), uploadedBy: z.string(),
  screenshot: z.object({ capturedAt: z.string() }) });
/** Check the saved upload before deriving a download or text preview path. */
export function uploadedFile(row: ChatRow) {
  if (row.type !== 'file.uploaded') return undefined;
  const parsed = attachment.safeParse(row.data);
  if (!parsed.success) return undefined;
  const file = parsed.data, path = `uploads/${file.conversationId}/${file.fileId}/${file.name}`;
  return { ...file, path, textPath: file.mime === 'application/pdf' ? `${path}.md` : path };
}

/** Identify screenshot rejections separately from other file refusals. */
function rejectedScreenshot(
  row: ChatRow,
): { fileId: string; uploadedBy: string; capturedAt: string } | undefined {
  if (row.type !== 'file.rejected') return undefined;
  const parsed = rejectedScreenshotSchema.safeParse(row.data);
  if (!parsed.success) return undefined;
  return { fileId: parsed.data.fileId, uploadedBy: parsed.data.uploadedBy,
    capturedAt: parsed.data.screenshot.capturedAt };
}

/** Show a rejected screenshot without including an attachment. */
function rejectedScreenshotTurn(row: ChatRow, memberId: string): Turn | undefined {
  const rejected = rejectedScreenshot(row);
  if (!rejected) return undefined;
  return {
    id: row.id,
    author: rejected.uploadedBy === memberId ? TurnAuthor.You : TurnAuthor.Participant,
    text: '',
    time: row.time,
    state: 'done',
    tools: [],
    files: [],
    screenshotRejected: true,
  };
}

/** Collect the rejected captures that can no longer appear as pending. */
export function rejectedScreenshotIds(rows: ChatRow[]): string[] {
  const ids: string[] = [];
  for (const row of rows) {
    const rejected = rejectedScreenshot(row);
    if (rejected) ids.push(rejected.fileId);
  }
  return ids;
}
