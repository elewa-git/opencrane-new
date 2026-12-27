/** @file Check the rows and live updates that keep an open conversation in sync with Server. */
import { z } from 'zod';

import {
  agentNativeConsentRefusedDataSchema,
  agentToolCallFinishedDataSchema,
} from '@opencrane/events-conversations-activity/tool-activity';
import { commandActivityLabelSchema }
  from '@opencrane/events-conversations-activity/command-activity';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { DecisionEventType } from '@opencrane/events-decisions';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import { messageJsonSchema } from '@opencrane/protocol-json';

/** Check whether the assistant’s computer is ready, starting, recovering or unnecessary. */
export const computerStateSchema = z.enum(['ready', 'starting', 'recovering', 'not_applicable']);
/** Describe the computer state shown beside an open conversation. */
export type ComputerState = z.infer<typeof computerStateSchema>;
/** Ask for live updates after the last conversation position the browser has seen. */
export const chatSubscribeSchema = z.object({ type: z.literal('subscribe'), topic: z.literal('conversation'),
  conversationId: chatIdSchema, since: z.int().nonnegative(), generation: z.int().nonnegative().optional() }).strict();

// Only the display fields are optional. A saved decision still needs an outcome.
const toolRowDataSchema = z.object({
  status: agentToolCallFinishedDataSchema.shape.status.optional(),
});
const decisionRowDataSchema = z.object({
  outcome: decisionRecordedDataSchema.shape.outcome.optional(),
});
const commandRowDataSchema = z.object({
  activityLabel: commandActivityLabelSchema.optional(),
  preview: z.string().max(16_384).optional(),
});
const dispatchFields = toolDispatchRecordedDataSchema.shape;
// Check only display fields here. Keep adapter evidence checks on the full stored event.
const toolDispatchDisplayDataSchema = z.strictObject({
  conversationId: dispatchFields.conversationId,
  turnId: dispatchFields.turnId,
  callId: dispatchFields.callId,
  serverId: dispatchFields.serverId,
  toolName: dispatchFields.toolName,
  requestId: dispatchFields.requestId,
  logicalRequestId: dispatchFields.logicalRequestId,
  approvalId: dispatchFields.approvalId,
  startedAt: dispatchFields.startedAt,
  durationMs: dispatchFields.durationMs,
  outcome: dispatchFields.outcome,
  evidence: dispatchFields.evidence,
});

// The index signature must allow the pending browser row to omit its attachment list.
const extraChatField = messageJsonSchema.optional();
const chatDisplayRow = z.object({
  id: z.string(),
  position: z.int().nonnegative(),
  type: z.string(),
  time: z.string(),
  data: z.object({
    text: z.string().optional(),
    turnId: z.string().optional(),
    callId: z.string().optional(),
    nativeRequestId: z.string().optional(),
    serverName: z.string().optional(),
    serverId: z.string().optional(),
    toolName: z.string().optional(),
    status: z.string().optional(),
    durationMs: z.int().nonnegative().optional(),
    logicalRequestId: z.string().optional(),
    startedAt: z.iso.datetime().optional(),
    evidence: toolDispatchRecordedDataSchema.shape.evidence.optional(),
    outcome: z.string().optional(),
    requestId: z.string().optional(),
    approvalId: z.string().optional(),
    messageId: z.string().optional(),
    authorId: z.string().optional(),
    attachmentIds: z.array(chatIdSchema).optional(),
    closedBy: z.string().optional(),
    conversationId: z.string().optional(),
    publicationKind: z.enum(['final', 'interim']).optional(),
    path: z.string().optional(),
    exitCode: z.number().optional(),
    activityLabel: commandRowDataSchema.shape.activityLabel,
    preview: commandRowDataSchema.shape.preview,
    commandDigest: z.string().optional(),
    reason: z.string().optional(),
    contentType: z.string().optional(),
  }).catchall(extraChatField),
});
type DisplayRow = z.output<typeof chatDisplayRow>;

/** Keep the original error for a chat whose membership does not match its mode. */
function validateCreationRow(row: DisplayRow, context: z.RefinementCtx): void
{
  const parsed = conversationCreatedDataSchema.safeParse(row.data);
  if (parsed.success)
    return;
  const issue = { code: 'custom' as const, message: 'Invalid conversation mode', path: ['data'] };
  context.addIssue(issue);
}

/** Apply extra rules only to the event that owns the field. */
function displayValidator(type: string)
{
  switch (type)
  {
    case ComputerReportType.NativeConsentRefused:
      return agentNativeConsentRefusedDataSchema;
    case ComputerReportType.CommandRan:
      return commandRowDataSchema;
    case DecisionEventType.ToolDispatchRecorded:
      return toolDispatchDisplayDataSchema;
    case ComputerReportType.ToolCallStarted:
    case ComputerReportType.ToolCallFinished:
      return toolRowDataSchema;
    case DecisionEventType.Recorded:
      return decisionRowDataSchema;
    default:
      return undefined;
  }
}

/** Retain the path below data so a feed or socket reply identifies the invalid field. */
function validateRowFields(row: DisplayRow, context: z.RefinementCtx): void
{
  if (row.type === ConversationEventType.Created)
    return validateCreationRow(row, context);
  const validator = displayValidator(row.type);
  if (!validator)
    return;
  const parsed = validator.safeParse(row.data);
  if (parsed.success)
    return;
  for (const issue of parsed.error.issues)
  {
    const rowIssue = { ...issue, path: ['data', ...issue.path] };
    context.addIssue(rowIssue);
  }
}

/** Check the fields a client can display for each kind of saved conversation event. */
export const chatRowSchema = chatDisplayRow.superRefine(validateRowFields);

const chatUpdateSchema = z.object({ version: z.literal(1), topic: z.literal('conversation'), conversationId: z.string(),
  type: z.enum(['event', 'ready', 'resync', 'refused']), position: z.int().nonnegative(), generation: z.int().nonnegative(),
  row: chatRowSchema.optional(),
  computerState: computerStateSchema.optional(),
  computerRecovered: z.boolean().optional(),
  computerLostAt: z.string().datetime().optional(),
  dispatcherReady: z.boolean().optional(),
}).strict();

/** Use the checked conversation frame names when deciding whether to reload or clear a chat. */
export const chatUpdateKind = chatUpdateSchema.shape.type.enum;

const budgetStopNotificationSchema = chatUpdateSchema.extend({
  type: z.literal('budget_stop'),
  turnId: chatIdSchema,
  row: z.never().optional(),
  computerState: z.never().optional(),
  computerRecovered: z.never().optional(),
  computerLostAt: z.never().optional(),
  dispatcherReady: z.never().optional(),
});
/** Check private output against the conversation, turn and input that requested it. */
export const privateReplySchema = z.strictObject({
  version: z.literal(1), topic: z.literal('conversation'), type: z.literal('private_reply'),
  conversationId: chatIdSchema, turnId: chatIdSchema, threadId: chatIdSchema,
  generation: z.int().positive(), inputGeneration: chatIdSchema,
  data: chatRowSchema.shape.data.pick({ text: true, turnId: true }).required().strict(),
});
const privateReplyPayloadFields = { data: true } as const;
const privateReplyIdentitySchema = privateReplySchema.omit(privateReplyPayloadFields);
const privateOutputClearedShape = {
  type: z.literal('private_output_cleared'),
};
/** Identify the private reply the browser must remove when its output is cleared. */
export const privateOutputClearedSchema = privateReplyIdentitySchema.extend(privateOutputClearedShape);
/** Accept an ordinary chat update or a budget stop tied to a specific turn. */
export const chatMessageSchema = z.union([chatUpdateSchema, budgetStopNotificationSchema]);

/** Check a page of chat rows and the position from which live updates can continue. */
export const chatFeedSchema = z.object({
  rows: z.array(chatRowSchema), position: z.int().nonnegative(), generation: z.int().nonnegative(),
  before: z.int().positive().nullable().optional(),
  computerState: computerStateSchema, computerRecovered: z.boolean().optional(),
  computerLostAt: z.string().datetime().optional(),
  dispatcherReady: z.boolean().optional(),
});

/** Describe one displayable event in a chat page or live update. */
export type ChatRow = z.infer<typeof chatRowSchema>;
