/** @file Describe Codex command and tool activity without copying raw private requests. */

import { BridgeFailure } from '@opencrane/events-conversations-reports/failure-reasons';
import { sha256Hex } from '@opencrane/events-digest';
import { isToolCallText } from '@opencrane/events-tools-calls/text';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { TurnExecutionMode, TurnStatus } from '@opencrane/events-conversations-turns/fields';
import { computerSessionConfiguration } from '../codex/codex-config.ts';
import { CodexItem, CodexNotification, CodexTurnStatus } from '../codex/notifications/methods.ts';
import { CodexNativeRequest } from '../codex/notifications/native.ts';
import { notificationFields } from '../json/message.ts';
import type { JsonObject, JsonValue } from '../json/message.types.ts';
import type { Turn } from '../turns/input/turn-frame.types.ts';
import { nativeRefusal } from '../turns/threads/native-requests.ts';
import { commandActivityLabel } from './command-label.ts';
import type { BridgeReport } from './report-journal.types.ts';

type ItemReport = {
  /** Activity that the bridge can send to Server. */
  type: (typeof ComputerReportType)[keyof typeof ComputerReportType];
  /** Include only the fields needed to describe this activity. */
  data: Partial<BridgeReport>;
};

/** Describe a local command without copying its raw text to the conversation. */
function commandReport(command: string, exitCode: number): ItemReport
{
  const commandDigest = sha256Hex(command);
  const activityLabel = commandActivityLabel(command);
  const data = { commandDigest, exitCode, activityLabel };
  return { type: ComputerReportType.CommandRan, data };
}

/** Find an admitted tool server by the key supplied to Codex. */
function admittedServer(input: Turn, key: JsonValue | undefined)
{
  /** Require an exact key match before attributing a report to this server. */
  function hasServerKey(server: NonNullable<Turn['tools']>[number])
  {
    return server.key === key;
  }
  return input.tools?.find(hasServerKey);
}

/** Describe an admitted tool call without arguments, results or Codex error text. */
function toolReport(input: Turn, item: JsonObject, finished: boolean): ItemReport | undefined
{
  if (input.executionMode === TurnExecutionMode.Restricted || item['type'] !== CodexItem.McpToolCall)
    return;
  const server = admittedServer(input, item['server']);
  const callId = item['id'];
  const toolName = item['tool'];
  if (!server || !isToolCallText(callId) || !isToolCallText(toolName))
    return;
  const data: Partial<BridgeReport> = { callId, serverId: server.serverId, toolName };
  if (!finished)
    return { type: ComputerReportType.ToolCallStarted, data };

  data.status = TurnStatus.Failed;
  if (item['status'] === CodexTurnStatus.Completed)
    data.status = TurnStatus.Completed;
  const durationMs = item['durationMs'];
  if (typeof durationMs === 'number' && Number.isSafeInteger(durationMs) && durationMs >= 0)
    data.durationMs = durationMs;
  return { type: ComputerReportType.ToolCallFinished, data };
}

/** Translate a supported Codex item into a bridge report. */
export function itemReport(input: Turn, params: JsonObject, method: JsonValue | undefined,
  requestId?: JsonValue, codexTurnId?: string): ItemReport | undefined
{
  if (method === CodexNativeRequest.Consent)
    return nativeConsentReport(input, params, requestId, codexTurnId);

  const native = nativeRequestReport(input, params, method, requestId, codexTurnId);
  if (native)
    return native;
  if (method !== CodexNotification.ItemStarted && method !== CodexNotification.ItemCompleted)
    return;
  const item = notificationFields(params['item']);
  const finished = method === CodexNotification.ItemCompleted;
  const activity = toolReport(input, item, finished);
  if (activity || !finished)
    return activity;
  const command = item['command'];
  const exitCode = item['exitCode'];
  if (computerSessionConfiguration(input).localTools && item['type'] === CodexItem.CommandExecution
    && typeof command === 'string' && typeof exitCode === 'number')
    return commandReport(command, exitCode);
  if (item['type'] === CodexItem.AgentMessage && typeof item['text'] === 'string') {
    const id = item['id'];
    if (typeof id !== 'string' && typeof id !== 'number')
      return;
    const data = { messageId: String(id), text: item['text'] };
    return { type: ComputerReportType.MessageCompleted, data };
  }
  return;
}

/** Accept text and safe integer identifiers shared by native permission and consent requests. */
function nativeId(value: JsonValue | undefined)
{
  if (typeof value !== 'string' && (typeof value !== 'number' || !Number.isSafeInteger(value)))
    return;
  const id = String(value);
  if (isToolCallText(id))
    return id;
  return;
}

/** Report refused consent, adding a server identifier only for a recognised key. */
function nativeConsentReport(input: Turn, params: JsonObject, requestId: JsonValue | undefined,
  codexTurnId: string | undefined): ItemReport | undefined
{
  const turnId = params['turnId'];
  if (turnId !== undefined && turnId !== null && turnId !== codexTurnId)
    return;
  const nativeRequestId = nativeId(requestId);
  const serverName = params['serverName'];
  if (!nativeRequestId || !isToolCallText(serverName))
    return;
  const server = admittedServer(input, serverName);
  const data: Partial<BridgeReport> = { nativeRequestId, serverName, reason: BridgeFailure.Consent };
  if (server)
    data.serverId = server.serverId;
  return { type: ComputerReportType.NativeConsentRefused, data };
}

/** Report a native permission refusal only for the active Codex turn. */
function nativeRequestReport(input: Turn, params: JsonObject, method: JsonValue | undefined,
  requestId: JsonValue | undefined, codexTurnId: string | undefined): ItemReport | undefined
{
  if (requestId === undefined || typeof method !== 'string')
    return;
  if (input.executionMode === TurnExecutionMode.Restricted || !codexTurnId ||
    params['turnId'] !== codexTurnId)
    return;
  const nativeRequestId = nativeId(requestId);
  if (!nativeRequestId)
    return;
  const data = { nativeRequestId, ...nativeRefusal(method) };
  return { type: ComputerReportType.NativeRequestRefused, data };
}
