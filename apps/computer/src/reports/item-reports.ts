/** @file Describe Codex command and tool activity without copying raw private requests. */

import { sha256Hex } from '@opencrane/events/digest';
import { computerSessionConfiguration } from '../codex/codex-config.ts';
import { nativeRefusal } from '../turns/threads/native-requests.ts';
import { isToolCallText } from '@opencrane/events/tool-call';
import { record } from '../codex/http.ts';
import { commandActivityLabel } from './command-label.ts';
import type { BridgeReport } from './report-journal.types.ts';
import type { Turn } from '../turns/input/turn-frame.types.ts';

/** Build the command activity report from the command and exit status. */
function commandReport(command: string, exitCode: number, preview?: string) {
  const commandDigest = sha256Hex(command);
  const activityLabel = commandActivityLabel(command);
  return { type: 'agent.command_ran', data: { commandDigest, exitCode, activityLabel,
    ...(preview ? { preview } : {}) } };
}

/** Identify a tool operation against the servers available to this turn. */
function toolReport(input: Turn, item: Record<string, unknown>, finished: boolean) {
  if (input.executionMode === 'restricted' || item['type'] !== 'mcpToolCall') return;
  /** Match a server by the key supplied to Codex. */
  function hasServerKey(server: NonNullable<Turn['tools']>[number]) {
    return server.key === item['server'];
  }
  const server = input.tools?.find(hasServerKey);
  const callId = item['id'];
  const toolName = item['tool'];
  if (!server || !isToolCallText(callId) || !isToolCallText(toolName)) {
    return;
  }
  // Keep arguments, results and Codex error text out of the saved report.
  const report: Partial<BridgeReport> = { callId, serverId: server.serverId, toolName };
  if (finished) {
    report.status = 'failed';
    if (item['status'] === 'completed') report.status = 'completed';
    const durationMs = item['durationMs'];
    if (typeof durationMs === 'number' && Number.isSafeInteger(durationMs) && durationMs >= 0) {
      report.durationMs = durationMs;
    }
  }
  return report;
}

/** Translate a supported Codex item into a bridge report. */
export function itemReport(input: Turn, params: Record<string, unknown>, method: unknown,
  requestId?: unknown, codexTurnId?: string, preview?: string) {
  if (method === 'mcpServer/elicitation/request') {
    const data = nativeConsentReport(input, params, requestId, codexTurnId);
    if (data) return { type: 'agent.native_consent_refused', data };
    return;
  }
  const nativeData = nativeRequestReport(input, params, method, requestId, codexTurnId);
  if (nativeData) return { type: 'agent.native_request_refused', data: nativeData };
  if (method !== 'item/started' && method !== 'item/completed') return;
  const item = record(params['item']);
  const finished = method === 'item/completed';
  const toolData = toolReport(input, item, finished);
  if (toolData) {
    let type = 'agent.tool_call_started';
    if (finished) type = 'agent.tool_call_finished';
    return { type, data: toolData };
  }
  if (!finished) return;
  const command = item['command'];
  const exitCode = item['exitCode'];
  if (computerSessionConfiguration(input).localTools && item['type'] === 'commandExecution'
    && typeof command === 'string' && typeof exitCode === 'number') {
    return commandReport(command, exitCode, preview);
  }
  if (item['type'] === 'agentMessage' && typeof item['text'] === 'string') {
    return { type: 'agent.message_completed', data: {
      messageId: String(item['id']), text: item['text'],
    } };
  }
  return;
}

/** Report a consent request only for a recognised tool server. */
function nativeConsentReport(input: Turn, params: Record<string, unknown>,
  requestId: unknown, codexTurnId: string | undefined) {
  if (params['turnId'] !== undefined && params['turnId'] !== null &&
      params['turnId'] !== codexTurnId) return;
  if (typeof requestId !== 'string' && !Number.isSafeInteger(requestId)) return;
  const nativeRequestId = String(requestId);
  const serverName = params['serverName'];
  if (!isToolCallText(nativeRequestId) || !isToolCallText(serverName)) return;
  /** Check whether the request identifies the admitted server. */
  function namesServer(server: NonNullable<Turn['tools']>[number]) {
    return server.key === serverName;
  }
  const server = input.tools?.find(namesServer);
  const data: Partial<BridgeReport> = { nativeRequestId, serverName,
    reason: 'unsupported_native_consent' };
  if (server) data.serverId = server.serverId;
  return data;
}

/** Prepare the safe outcome of a native permission request. */
function nativeRequestReport(input: Turn, params: Record<string, unknown>, method: unknown,
  requestId: unknown, codexTurnId: string | undefined) {
  if (requestId === undefined || typeof method !== 'string') return;
  if (input.executionMode === 'restricted' || !codexTurnId ||
      params['turnId'] !== codexTurnId) return;
  if (typeof requestId !== 'string' &&
      (typeof requestId !== 'number' || !Number.isSafeInteger(requestId))) return;
  const nativeRequestId = String(requestId);
  if (!isToolCallText(nativeRequestId)) return;
  return { nativeRequestId, ...nativeRefusal(method) };
}
