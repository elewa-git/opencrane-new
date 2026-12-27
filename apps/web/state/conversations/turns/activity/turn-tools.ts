/** @file Match saved command and tool reports to the assistant turn that produced them. */

import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import {
  ToolStatus, TurnState, unnamedTool, type FinishedToolStatus, type ToolActivityRecord, type Turn,
} from '../chat-state.types.ts';
import { failedTurnActivity } from '../turn-failure.ts';

const commandExit = {
  Successful: 0,
  TimedOut: 124,
  CannotStart: 126,
  NotInstalled: 127,
  Killed: 137,
} as const;
const noExitReport = 'unknown';
const commandLabel = 'Ran a command';

/** Avoid reporting unfinished calls as successful when the turn ends. */
export function markRunningCallsUnconfirmed(turn: Turn): void
{
  for (const tool of turn.tools) {
    if (tool.status !== ToolStatus.Running)
      continue;
    tool.status = ToolStatus.Unconfirmed;
    tool.detail = 'No finish report was received before the turn ended';
  }
}


/** Explain common command failures without including private command output. */
function commandExitDetail(exitCode: number | undefined): string
{
  if (exitCode === commandExit.Successful)
    return 'Completed';
  if (exitCode === commandExit.NotInstalled)
    return 'The program is not installed on the computer';
  if (exitCode === commandExit.CannotStart)
    return 'The program could not be started';
  if (exitCode === commandExit.TimedOut || exitCode === commandExit.Killed) {
    return 'Stopped: took too long or ran out of memory';
  }
  return `Failed (exit code ${exitCode ?? noExitReport})`;
}

/** Keep the activity list in step with the reports received for this turn. */
export function updateTurnTools(turn: Turn, row: ChatRow): void
{
  if ((row.type === ConversationEvent.ToolStarted || row.type === ConversationEvent.ToolFinished)
    && turn.state !== TurnState.Working && turn.state !== TurnState.Stopping)
    return;
  if (row.type === ConversationEvent.TurnFailed) {
    const failure = failedTurnActivity(turn.state, row);
    if (failure) {
      turn.tools.push(failure);
    }
    return;
  }
  if (row.type === ConversationEvent.NativeConsentRefused) {
    addNativeConsentRefusal(turn, row);
    return;
  }
  if (row.type === ConversationEvent.ToolStarted) {
    const toolName = row.data.toolName ?? unnamedTool;
    const callId = row.data.callId;
    turn.tools.push({
      id: row.id,
      ...(callId ? { callId } : {}),
      label: toolName,
      detail: 'Tool call in progress',
      failed: false,
      status: ToolStatus.Running,
      time: row.time,
    });
    return;
  }
  if (row.type === ConversationEvent.ToolFinished) {
    finishToolCall(turn, row);
    return;
  }
  if (row.type !== ConversationEvent.CommandRan)
    return;
  const succeeded = row.data.exitCode === commandExit.Successful;
  const label = row.data.activityLabel ?? commandLabel;
  const detail = commandExitDetail(row.data.exitCode);
  turn.tools.push({ id: row.id, label, detail, command: true,
    failed: !succeeded, time: row.time,
    ...(row.data.preview ? { preview: row.data.preview } : {}) });
}

/** Record the refused request without implying that a tool was allowed. */
function addNativeConsentRefusal(turn: Turn, row: ChatRow): void
{
  const nativeRequestId = row.data.nativeRequestId;
  if (!nativeRequestId)
    return;
  const refusal: ToolActivityRecord = {
    id: row.id,
    label: 'Unsupported native consent',
    detail: 'No gateway permission was granted.',
    failed: true,
    nativeRequestId,
    turnId: turn.id,
    time: row.time,
  };
  if (row.data.serverName)
    refusal.serverName = row.data.serverName;
  turn.tools.push(refusal);
}

/** Match a finish report to the original call before displaying its outcome. */
function finishToolCall(turn: Turn, row: ChatRow): void
{
  const callId = row.data.callId;
  const tool = callId ? findToolByCallId(turn.tools, callId) : undefined;
  const status = finishedToolStatus(row.data.status);
  const toolName = row.data.toolName ?? tool?.label ?? unnamedTool;
  const detail = finishedToolDetail(status);
  if (tool) {
    tool.label = toolName;
    tool.detail = detail;
    tool.failed = status === ToolStatus.Failed;
    tool.status = status;
    if (row.data.durationMs !== undefined)
      tool.durationMs = row.data.durationMs;
    return;
  }
  // Keep a finished call visible when history starts after its start event.
  turn.tools.push({
    id: row.id,
    ...(callId ? { callId } : {}),
    label: toolName,
    detail,
    failed: status === ToolStatus.Failed,
    status,
    ...(row.data.durationMs !== undefined ? { durationMs: row.data.durationMs } : {}),
    time: row.time,
  });
}

/** Find the tracked tool call that a report belongs to. */
function findToolByCallId(tools: ToolActivityRecord[], callId: string): ToolActivityRecord | undefined
{
  for (const tool of tools) {
    if (tool.callId === callId)
      return tool;
  }
  return undefined;
}

/** Retain a neutral status when the report gives no definite outcome. */
function finishedToolStatus(status: string | undefined): FinishedToolStatus
{
  if (status === ToolStatus.Completed)
    return ToolStatus.Completed;
  if (status === ToolStatus.Failed)
    return ToolStatus.Failed;
  return ToolStatus.Finished;
}

/** Explain a finished call without assuming that it succeeded. */
function finishedToolDetail(status: FinishedToolStatus): string
{
  if (status === ToolStatus.Completed)
    return 'Tool call completed';
  if (status === ToolStatus.Failed)
    return 'Tool call failed';
  return 'Tool call finished';
}
