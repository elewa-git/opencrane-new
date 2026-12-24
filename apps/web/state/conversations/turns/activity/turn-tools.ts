/** @file Match saved command and tool reports to the assistant turn that produced them. */

import type { ChatRow } from '@opencrane/protocol';
import type { ToolActivityRecord, Turn } from '../chat-state.types.ts';
import { failedTurnActivity } from '../turn-failure.ts';

/** Avoid reporting unfinished calls as successful when the turn ends. */
export function markRunningCallsUnconfirmed(turn: Turn): void {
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
export function updateTurnTools(turn: Turn, row: ChatRow): void {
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
