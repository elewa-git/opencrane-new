import { turnFailureReasons } from '@opencrane/events/bridge-failure-reason';
import { recordIdSchema, storageSafeTextSchema } from '@opencrane/events';
import { artifactListSchema } from '@opencrane/events';
import {
  agentToolCallStartedDataSchema, agentToolCallFinishedDataSchema,
  agentNativeConsentRefusedDataSchema, agentNativeRequestRefusedDataSchema,
  commandActivityLabelSchema,
} from '@opencrane/events';
import { z } from 'zod';
import type { ComputerReport } from './computer-report.types.ts';

const existingReportSchema = z.object({
  artifacts: artifactListSchema.optional(), sequence: z.int().positive(), previousSequence: z.int().nonnegative().optional(), conversationId: recordIdSchema,
  turnId: z.string(), assistantId: z.string(), requesterId: z.string().optional(), threadId: z.string().optional(), messageId: z.string().optional(), text: storageSafeTextSchema.max(128_000).optional(),
  rootId: z.string().optional(), senderAttemptId: z.string().optional(),
  commandDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(), exitCode: z.int().optional(),
  activityLabel: commandActivityLabelSchema.optional(),
  preview: storageSafeTextSchema.min(1).max(16_384).optional(),
  executionMode: z.enum(['restricted', 'memory_free']).optional(),
  sharingClass: z.literal('shared_only').optional(),
  nativeTermination: z.literal('turn_completed').optional(),
  reason: z.enum(['bridge_interrupted', ...turnFailureReasons]).optional(),
  type: z.enum(['agent.output_lost', 'agent.private_exited', 'agent.command_ran',
    'agent.reasoning_summarised', 'agent.turn_started', 'agent.turn_completed',
    'agent.turn_failed', 'agent.message_delta', 'agent.message_completed']),
}).strict();
const toolReportFields = {
  sequence: z.int().positive(), previousSequence: z.int().nonnegative().optional(),
  assistantId: z.string(), requesterId: z.string().optional(),
};
const toolStartedReportSchema = agentToolCallStartedDataSchema.extend({
  ...toolReportFields, type: z.literal('agent.tool_call_started'),
});
const toolFinishedReportSchema = agentToolCallFinishedDataSchema.extend({
  ...toolReportFields, type: z.literal('agent.tool_call_finished'),
});
const nativeConsentReportSchema = agentNativeConsentRefusedDataSchema.extend({
  ...toolReportFields, type: z.literal('agent.native_consent_refused'),
});
const nativeRequestReportSchema = agentNativeRequestRefusedDataSchema.extend({
  ...toolReportFields, type: z.literal('agent.native_request_refused'),
});
const reportSchema = z.union([
  nativeRequestReportSchema,
  nativeConsentReportSchema,
  existingReportSchema, toolStartedReportSchema, toolFinishedReportSchema,
]);

/** Expose a command preview only when the computer supplied one. */
function commandReportData(report: z.infer<typeof existingReportSchema>) {
  const common = { conversationId: report.conversationId, turnId: report.turnId };
  const data = { ...common, commandDigest: z.string().parse(report.commandDigest),
    exitCode: z.number().parse(report.exitCode), activityLabel: report.activityLabel };
  if (!report.preview) return data;
  const view = { preview: report.preview };
  return { ...data, view };
}
/** Keep only the fields allowed in the saved event for this kind of report. */
function reportData(report: ComputerReport, assistantId: string) {
  const common = { conversationId: report.conversationId, turnId: report.turnId };
  if (report.type === 'agent.native_request_refused') {
    return { ...common, nativeRequestId: report.nativeRequestId,
      requestKind: report.requestKind, outcome: report.outcome };
  } else if (report.type === 'agent.native_consent_refused') {
    return { ...common, nativeRequestId: report.nativeRequestId, serverName: report.serverName,
      serverId: report.serverId, reason: report.reason };
  } else if (report.type === 'agent.tool_call_started') {
    return { ...common, callId: report.callId, serverId: report.serverId,
      toolName: report.toolName };
  } else if (report.type === 'agent.tool_call_finished') {
    return { ...common, callId: report.callId, serverId: report.serverId,
      toolName: report.toolName, status: report.status, durationMs: report.durationMs };
  } else if (report.type === 'agent.command_ran') {
    return commandReportData(report);
  } else if (report.type === 'agent.reasoning_summarised') {
    return { ...common, utterance: z.string().parse(report.text) };
  } else if (report.type === 'agent.turn_started') {
    const data: typeof common & { assistantId: string; threadId?: string;
      executionMode?: 'restricted' | 'memory_free'; sharingClass?: 'shared_only' } = {
      ...common, assistantId,
    };
    if (report.threadId) data.threadId = report.threadId;
    if (report.executionMode) data.executionMode = report.executionMode;
    if (report.sharingClass) data.sharingClass = report.sharingClass;
    return data;
  } else if (report.type === 'agent.turn_failed') {
    return failedTurnData(report);
  } else if (report.type === 'agent.turn_completed' || report.type === 'agent.output_lost'
    || report.type === 'agent.private_exited') {
    return common;
  } else {
    return { ...common, messageId: z.string().parse(report.messageId), contentType: 'text',
      utterance: z.string().parse(report.text) };
  }
}

/** Keep the previous interruption reason when an older computer omits the cause. */
function failedTurnData(report: z.infer<typeof existingReportSchema>) {
  const data = { conversationId: report.conversationId, turnId: report.turnId,
    reason: report.reason ?? 'bridge_interrupted' };
  if (report.nativeTermination) {
    return { ...data, nativeTermination: report.nativeTermination };
  }
  return data;
}

export { reportSchema, reportData };
export type { ComputerReport } from './computer-report.types.ts';
