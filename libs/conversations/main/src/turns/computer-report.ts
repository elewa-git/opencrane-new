import { z } from 'zod';
import { ComputerReportType } from '@opencrane/events-conversations-reports';

import { reportSchema, type existingReportSchema } from './computer-report.schema.ts';
import type { ComputerReport } from './computer-report.types.ts';

export { maxReportTextLength } from './computer-report.schema.ts';

/** Expose a command preview only when the computer supplied one. */
function commandReportData(report: z.infer<typeof existingReportSchema>)
{
  const common = { conversationId: report.conversationId, turnId: report.turnId };
  const data = { ...common, commandDigest: z.string().parse(report.commandDigest),
    exitCode: z.number().parse(report.exitCode), activityLabel: report.activityLabel };
  if (!report.preview) return data;
  const view = { preview: report.preview };
  return { ...data, view };
}
/** Keep only the fields allowed in the saved event for this kind of report. */
function reportData(report: ComputerReport, assistantId: string)
{
  const common = { conversationId: report.conversationId, turnId: report.turnId };
  if (report.type === ComputerReportType.NativeRequestRefused) {
    return { ...common, nativeRequestId: report.nativeRequestId,
      requestKind: report.requestKind, outcome: report.outcome };
  } else if (report.type === ComputerReportType.NativeConsentRefused) {
    return { ...common, nativeRequestId: report.nativeRequestId, serverName: report.serverName,
      serverId: report.serverId, reason: report.reason };
  } else if (report.type === ComputerReportType.ToolCallStarted) {
    return { ...common, callId: report.callId, serverId: report.serverId,
      toolName: report.toolName };
  } else if (report.type === ComputerReportType.ToolCallFinished) {
    return { ...common, callId: report.callId, serverId: report.serverId,
      toolName: report.toolName, status: report.status, durationMs: report.durationMs };
  } else if (report.type === ComputerReportType.CommandRan) {
    return commandReportData(report);
  } else if (report.type === ComputerReportType.ReasoningSummarised) {
    return { ...common, utterance: z.string().parse(report.text) };
  } else if (report.type === ComputerReportType.TurnStarted) {
    const data: typeof common & { assistantId: string; threadId?: string;
      executionMode?: 'restricted' | 'memory_free'; sharingClass?: 'shared_only' } = {
      ...common, assistantId,
    };
    if (report.threadId) data.threadId = report.threadId;
    if (report.executionMode) data.executionMode = report.executionMode;
    if (report.sharingClass) data.sharingClass = report.sharingClass;
    return data;
  } else if (report.type === ComputerReportType.TurnFailed) {
    return failedTurnData(report);
  } else if (report.type === ComputerReportType.TurnCompleted || report.type === ComputerReportType.OutputLost
    || report.type === ComputerReportType.PrivateExited) {
    return common;
  } else {
    return { ...common, messageId: z.string().parse(report.messageId), contentType: 'text',
      utterance: z.string().parse(report.text) };
  }
}

/** Keep the previous interruption reason when an older computer omits the cause. */
function failedTurnData(report: z.infer<typeof existingReportSchema>)
{
  const data = { conversationId: report.conversationId, turnId: report.turnId,
    reason: report.reason ?? 'bridge_interrupted' };
  if (report.nativeTermination) {
    return { ...data, nativeTermination: report.nativeTermination };
  }
  return data;
}

export { reportSchema, reportData };
export type { ComputerReport } from './computer-report.types.ts';
