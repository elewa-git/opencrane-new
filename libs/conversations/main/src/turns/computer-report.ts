import { z } from 'zod';

import {
  ComputerReportType,
  agentNativeConsentRefusedDataSchema,
  agentNativeRequestRefusedDataSchema,
  agentToolCallFinishedDataSchema,
  agentToolCallStartedDataSchema,
  artifactListSchema,
  commandActivityLabelSchema,
  recordIdSchema,
  storageSafeTextSchema,
} from '@opencrane/events';
import { turnFailureReasons } from '@opencrane/events/bridge-failure-reason';

import type { ComputerReport } from './computer-report.types.ts';

/** Apply the same limit to a single report and the combined text of adjacent reports. */
export const maxReportTextLength = 128_000;

const reportIdentity = {
  sequence: z.int().positive(),
  previousSequence: z.int().nonnegative().optional(),
  assistantId: z.string(),
  requesterId: z.string().optional(),
};

// Preserve the order of parsed fields. Computer report digests must still match after an upgrade.
const existingReportSchema = z.strictObject({
  artifacts: artifactListSchema.optional(),
  sequence: reportIdentity.sequence,
  previousSequence: reportIdentity.previousSequence,
  conversationId: recordIdSchema,
  turnId: z.string(),
  assistantId: reportIdentity.assistantId,
  requesterId: reportIdentity.requesterId,
  threadId: z.string().optional(),
  messageId: z.string().optional(),
  text: storageSafeTextSchema.max(maxReportTextLength).optional(),
  rootId: z.string().optional(),
  senderAttemptId: z.string().optional(),
  commandDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  exitCode: z.int().optional(),
  activityLabel: commandActivityLabelSchema.optional(),
  preview: storageSafeTextSchema.min(1).max(16_384).optional(),
  executionMode: z.enum(['restricted', 'memory_free']).optional(),
  sharingClass: z.literal('shared_only').optional(),
  nativeTermination: z.literal('turn_completed').optional(),
  reason: z.enum(['bridge_interrupted', ...turnFailureReasons]).optional(),
  type: z.enum([
    ComputerReportType.OutputLost,
    ComputerReportType.PrivateExited,
    ComputerReportType.CommandRan,
    ComputerReportType.ReasoningSummarised,
    ComputerReportType.TurnStarted,
    ComputerReportType.TurnCompleted,
    ComputerReportType.TurnFailed,
    ComputerReportType.MessageDelta,
    ComputerReportType.MessageCompleted,
  ]),
});

const toolStartedReportSchema = agentToolCallStartedDataSchema.extend({
  ...reportIdentity,
  type: z.literal(ComputerReportType.ToolCallStarted),
});
const toolFinishedReportSchema = agentToolCallFinishedDataSchema.extend({
  ...reportIdentity,
  type: z.literal(ComputerReportType.ToolCallFinished),
});
const nativeConsentReportSchema = agentNativeConsentRefusedDataSchema.extend({
  ...reportIdentity,
  type: z.literal(ComputerReportType.NativeConsentRefused),
});
const nativeRequestReportSchema = agentNativeRequestRefusedDataSchema.extend({
  ...reportIdentity,
  type: z.literal(ComputerReportType.NativeRequestRefused),
});
const reportSchema = z.union([
  nativeRequestReportSchema,
  nativeConsentReportSchema,
  existingReportSchema,
  toolStartedReportSchema,
  toolFinishedReportSchema,
]);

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
