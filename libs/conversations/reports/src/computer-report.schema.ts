/** @file Check each incoming Computer report before Server accepts it for replay or storage. */

import { z } from 'zod';

import {
  agentNativeConsentRefusedDataSchema,
  agentToolCallFinishedDataSchema,
  agentToolCallStartedDataSchema,
} from '@opencrane/events-conversations-activity/tool-activity';
import { agentNativeRequestRefusedDataSchema }
  from '@opencrane/events-conversations-activity/native-request';
import { commandActivityLabelSchema }
  from '@opencrane/events-conversations-activity/command-activity';
import { artifactListSchema } from '@opencrane/events/file-events';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import {
  turnExecutionModeSchema, turnSharingClassSchema,
} from '@opencrane/events-conversations-turns/fields';
import { agentTurnFailedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import { turnFailureReasons } from '@opencrane/events-conversations-reports/failure-reasons';

/** Apply the same limit to a single report and the combined text of adjacent reports. */
export const maxReportTextLength = 128_000;

/** Keep the original failure reason when a Computer omits the cause. */
export const legacyBridgeInterruption = 'bridge_interrupted';

const integer = z.int();
const previousSequence = integer.nonnegative();
const text = z.string();
const optionalText = text.optional();
const reportText = storageSafeTextSchema.max(maxReportTextLength);
const commandDigest = text.regex(/^[a-f0-9]{64}$/u);
const maxPreviewLength = 16_384;
const nonemptyPreview = storageSafeTextSchema.min(1);
const commandPreview = nonemptyPreview.max(maxPreviewLength);
const failureReason = z.enum([legacyBridgeInterruption, ...turnFailureReasons]);

const reportIdentity = {
  sequence: integer.positive(),
  previousSequence: previousSequence.optional(),
  assistantId: text,
  requesterId: optionalText,
};

// Preserve the order of parsed fields. Computer report digests must still match after an upgrade.
/** Check turn, command and message reports without changing the order used for digests. */
const existingReportSchema = z.strictObject({
  artifacts: artifactListSchema.optional(),
  sequence: reportIdentity.sequence,
  previousSequence: reportIdentity.previousSequence,
  conversationId: recordIdSchema,
  turnId: text,
  assistantId: reportIdentity.assistantId,
  requesterId: reportIdentity.requesterId,
  threadId: optionalText,
  messageId: optionalText,
  text: reportText.optional(),
  rootId: optionalText,
  senderAttemptId: optionalText,
  commandDigest: commandDigest.optional(),
  exitCode: integer.optional(),
  activityLabel: commandActivityLabelSchema.optional(),
  preview: commandPreview.optional(),
  executionMode: turnExecutionModeSchema.optional(),
  sharingClass: turnSharingClassSchema.optional(),
  nativeTermination: agentTurnFailedDataSchema.shape.nativeTermination,
  reason: failureReason.optional(),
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
/** Validate every field of the Computer report before reading its payload. */
const reportSchema = z.union([
  nativeRequestReportSchema,
  nativeConsentReportSchema,
  existingReportSchema,
  toolStartedReportSchema,
  toolFinishedReportSchema,
]);

export { existingReportSchema, reportSchema };
