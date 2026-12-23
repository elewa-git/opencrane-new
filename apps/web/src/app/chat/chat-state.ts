import { z } from 'zod';
import { failedReply, failedTurnActivity, incompleteReply } from './turn-failure.ts';
import { fileRefusalWords } from './file-refusal-words.ts';
import type { ChatConversation, ChatRow } from '@opencrane/protocol';

const normalColdStartSeconds = 15;

export function shouldShowMaintenance(
  waiting: string, waitSeconds: number, dispatcherReady: boolean,
): boolean {
  return waiting === 'starting' && waitSeconds >= normalColdStartSeconds
    && !dispatcherReady;
}

export interface Turn {
  id: string; author: 'you' | 'person' | 'agent'; text: string; time: string; endedAt?: string;
  endReportedAt?: string;
  state: 'working' | 'stopping' | 'done' | 'failed' | 'stopped' | 'lost';
  tools: ToolActivityRecord[];
  files: string[]; budgetStop?: 'budget_exhausted'; screenshotRejected?: true;
  reason?: string; executionMode?: 'restricted' | 'memory_free';
  stopRequested?: true;
}

export function turnContent(turn: Turn): string {
  return turn.text + turn.state + turn.files.join() + turn.tools.length;
}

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
export function turnStatusIcon(turn: Turn): string {
  if (turn.state === 'lost') return 'failed';
  if (turn.state === 'stopping') return 'working';
  return turn.state;
}

export function conversationStatus(state: Turn['state'] | undefined): ChatConversation['status'] {
  if (state === 'stopping') return 'working';
  return state ?? 'open';
}

export function isActiveTurn(turn: Turn): boolean {
  return turn.author === 'agent' && (turn.state === 'working' || turn.state === 'stopping');
}

export function hasSavedClose(conversation: ChatConversation | undefined, rows: ChatRow[]): boolean {
  return conversation?.status === 'closed'
    || rows.some(row => row.type === 'conversation.closed');
}

export function budgetStoppedTurnIds(turns: Turn[]): string[] {
  const stopped: string[] = [];
  for (const turn of turns) {
    if (turn.budgetStop) stopped.push(turn.id);
  }
  return stopped;
}

export function shouldAnnounceBudgetStop(row: ChatRow, readTurns: () => Turn[]): boolean {
  if (!isBudgetStop(row)) return false;
  const turnId = row.data.turnId ?? '';
  // Check before adding a row so the same stop gets one spoken notice.
  for (const turn of readTurns()) {
    if (turn.id === turnId && turn.budgetStop) return false;
  }
  return true;
}

export function recoveredLostTurn(recovered: boolean, lostAt: string, turns: Turn[]): boolean {
  if (!recovered || !lostAt) return false;
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    if (turn.author !== 'agent') continue;
    if (turn.state !== 'lost' && turn.state !== 'failed') return false;
    return Boolean(turn.endedAt && Date.parse(turn.endedAt) >= Date.parse(lostAt));
  }
  return false;
}

export function lastConfirmedTurnAt(turns: Turn[]): string {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    if (turn.author === 'agent' && turn.state === 'done') return turn.endedAt ?? '';
  }
  return '';
}

export function isBudgetStop(row: ChatRow): boolean {
  if (row.type === 'decision.recorded') return row.data['reason'] === 'budget_exhausted';
  return row.type === 'agent.turn_stop_requested' && row.data['reason'] === 'budget';
}

// Read the same scan result when an upload completes and when the chat reopens.
export const uploadReceipt = z.object({
  fileId: z.string(),
  scanWarning: z.literal('outdated').optional(),
});
export type UploadReceipt = z.infer<typeof uploadReceipt>;

export interface ChatAttachment extends UploadReceipt {
  turnId?: string | undefined;
  conversationId: string;
  name: string;
  size: number;
  mime: string;
  uploadedBy: string;
  screenshot?: {
    computerId: string;
    generation: number;
    capturedAt: string;
    width: number;
    height: number;
  } | undefined;
  path: string;
  textPath: string;
}

export interface ToolActivityRecord {
  id: string;
  label: string;
  detail: string;
  failed: boolean;
  command?: true;
  preview?: string;
  time: string;
  callId?: string;
  nativeRequestId?: string;
  serverName?: string;
  turnId?: string;
  status?: 'running' | 'completed' | 'failed' | 'finished' | 'unconfirmed';
  durationMs?: number;
}

export function findToolRecord(
  records: ToolActivityRecord[], recordId: string,
): ToolActivityRecord | undefined {
  for (const record of records) {
    if (record.id === recordId) return record;
  }
  return undefined;
}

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
      turns.push({ id: row.id, author: data.authorId === memberId ? 'you' : 'person',
        text: data.text ?? '', time: row.time, state: 'done', tools: [], files });
      const agent: Turn = { id: row.id, author: 'agent', text: '', time: row.time, state: 'working', tools: [], files: [] };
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

function filesForMessage(ids: string[] | undefined, uploads: Map<string, string>): string[] {
  const files: string[] = [];
  for (const fileId of ids ?? []) {
    const path = uploads.get(fileId);
    if (path) files.push(path);
  }
  return files;
}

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

function recordStopRequest(turn: Turn, row: ChatRow): void {
  turn.stopRequested = true;
  if (row.data.reason !== 'budget') return;
  turn.budgetStop = 'budget_exhausted';
  setBudgetStopState(turn, row.time);
}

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

function addStandaloneTurn(
  row: ChatRow, memberId: string, turns: Turn[], referenced: Set<string>,
): boolean {
  const file = uploadedFile(row);
  if (file) {
    if (row.data.turnId || referenced.has(file.fileId)) return true;
    turns.push({ id: row.id, author: file.uploadedBy === memberId ? 'you' : 'person',
      text: '', time: row.time, state: 'done', tools: [], files: [file.path] });
    return true;
  }
  const rejected = rejectedScreenshotTurn(row, memberId);
  if (!rejected) return false;
  turns.push(rejected);
  return true;
}

function markStoppingTurn(turns: Turn[], stoppingTurnId: string): void {
  if (!stoppingTurnId) return;
  for (const turn of turns) {
    if (turn.id === stoppingTurnId && turn.state === 'working') {
      turn.state = 'stopping';
    }
  }
}

function updateTurn(turn: Turn, row: ChatRow, parts: Map<string, string>,
  lostOutput: Set<string>): void {
  updateTurnOutcome(turn, row, lostOutput);
  updateTurnTools(turn, row);
  if (row.type === 'agent.file_changed') addAvailableFile(turn, row);
  updateTurnText(turn, row, parts);
}

function updateTurnOutcome(turn: Turn, row: ChatRow, lostOutput: Set<string>): void {
  if (row.type === 'agent.turn_started') {
    turn.executionMode = row.data['executionMode'] === 'restricted' ? 'restricted' : 'memory_free';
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

function markRunningCallsUnconfirmed(turn: Turn): void {
  for (const tool of turn.tools) {
    if (tool.status !== 'running') continue;
    tool.status = 'unconfirmed';
    tool.detail = 'No finish report was received before the turn ended';
  }
}


function commandExitDetail(exitCode: number | undefined): string {
  if (exitCode === 0) return 'Completed';
  if (exitCode === 127) return 'The program is not installed on the computer';
  if (exitCode === 126) return 'The program could not be started';
  if (exitCode === 124 || exitCode === 137) {
    return 'Stopped: took too long or ran out of memory';
  }
  return `Failed (exit code ${exitCode ?? 'unknown'})`;
}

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

function findToolByCallId(tools: ToolActivityRecord[], callId: string): ToolActivityRecord | undefined {
  for (const tool of tools) {
    if (tool.callId === callId) return tool;
  }
  return undefined;
}

function finishedToolStatus(status: string | undefined): 'completed' | 'failed' | 'finished' {
  if (status === 'completed') return 'completed';
  if (status === 'failed') return 'failed';
  return 'finished';
}

function finishedToolDetail(status: 'completed' | 'failed' | 'finished'): string {
  if (status === 'completed') return 'Tool call completed';
  if (status === 'failed') return 'Tool call failed';
  return 'Tool call finished';
}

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
export function uploadedFile(row: ChatRow) {
  if (row.type !== 'file.uploaded') return undefined;
  const parsed = attachment.safeParse(row.data);
  if (!parsed.success) return undefined;
  const file = parsed.data, path = `uploads/${file.conversationId}/${file.fileId}/${file.name}`;
  return { ...file, path, textPath: file.mime === 'application/pdf' ? `${path}.md` : path };
}

function rejectedScreenshot(
  row: ChatRow,
): { fileId: string; uploadedBy: string; capturedAt: string } | undefined {
  if (row.type !== 'file.rejected') return undefined;
  const parsed = rejectedScreenshotSchema.safeParse(row.data);
  if (!parsed.success) return undefined;
  return { fileId: parsed.data.fileId, uploadedBy: parsed.data.uploadedBy,
    capturedAt: parsed.data.screenshot.capturedAt };
}

function rejectedScreenshotTurn(row: ChatRow, memberId: string): Turn | undefined {
  const rejected = rejectedScreenshot(row);
  if (!rejected) return undefined;
  return {
    id: row.id,
    author: rejected.uploadedBy === memberId ? 'you' : 'person',
    text: '',
    time: row.time,
    state: 'done',
    tools: [],
    files: [],
    screenshotRejected: true,
  };
}

export function rejectedScreenshotIds(rows: ChatRow[]): string[] {
  const ids: string[] = [];
  for (const row of rows) {
    const rejected = rejectedScreenshot(row);
    if (rejected) ids.push(rejected.fileId);
  }
  return ids;
}
