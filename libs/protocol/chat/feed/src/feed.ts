/** @file Check the rows and live updates that keep an open conversation in sync with Server. */
import { z } from 'zod';

import {
  agentNativeConsentRefusedDataSchema,
  agentToolCallFinishedDataSchema,
} from '@opencrane/events-conversations-activity/tool-activity';
import { commandActivityLabelSchema }
  from '@opencrane/events-conversations-activity/command-activity';
import { ChildPublicationKind } from '@opencrane/events-conversations-children/publication';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { DecisionEventType } from '@opencrane/events-decisions';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import { messageJsonSchema } from '@opencrane/protocol-json';

const text = z.string();
const optionalText = text.optional();
const integer = z.int();
const nonnegative = integer.nonnegative();
const positive = integer.positive();
const flag = z.boolean();
const timestamp = text.datetime();
const conversationTopic = z.literal('conversation');
const subscription = 'subscribe';
const protocolVersion = z.literal(1);

/** Check whether the assistant’s computer is ready, starting, recovering or unnecessary. */
export const computerStateSchema = z.enum({
  /** The computer can take work. */
  ready: 'ready',
  /** The computer is preparing to run the assistant. */
  starting: 'starting',
  /** The dispatcher is restoring the computer after an interruption. */
  recovering: 'recovering',
  /** The conversation does not use an assistant computer. */
  not_applicable: 'not_applicable',
} as const);

/** Ask for live updates after the last conversation position the browser has seen. */
export const chatSubscribeSchema = z.strictObject({
  type: z.literal(subscription),
  topic: conversationTopic,
  conversationId: chatIdSchema,
  since: nonnegative,
  generation: nonnegative.optional(),
});

// Only the display fields are optional. A saved decision still needs an outcome.
const toolRowDataSchema = z.object({
  status: agentToolCallFinishedDataSchema.shape.status.optional(),
});
const decisionRowDataSchema = z.object({
  outcome: decisionRecordedDataSchema.shape.outcome.optional(),
});

const maximumPreviewLength = 16_384;
const preview = text.max(maximumPreviewLength);
const commandRowDataSchema = z.object({
  activityLabel: commandActivityLabelSchema.optional(),
  preview: preview.optional(),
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

const attachmentIds = z.array(chatIdSchema);
const publicationKind = z.enum([ChildPublicationKind.Final, ChildPublicationKind.Interim]);
const startTime = z.iso.datetime();
const exitCode = z.number();
const displayData = z.object({
  text: optionalText,
  turnId: optionalText,
  callId: optionalText,
  nativeRequestId: optionalText,
  serverName: optionalText,
  serverId: optionalText,
  toolName: optionalText,
  status: optionalText,
  durationMs: nonnegative.optional(),
  logicalRequestId: optionalText,
  startedAt: startTime.optional(),
  evidence: toolDispatchRecordedDataSchema.shape.evidence.optional(),
  outcome: optionalText,
  requestId: optionalText,
  approvalId: optionalText,
  messageId: optionalText,
  authorId: optionalText,
  attachmentIds: attachmentIds.optional(),
  closedBy: optionalText,
  conversationId: optionalText,
  publicationKind: publicationKind.optional(),
  path: optionalText,
  exitCode: exitCode.optional(),
  activityLabel: commandRowDataSchema.shape.activityLabel,
  preview: commandRowDataSchema.shape.preview,
  commandDigest: optionalText,
  reason: optionalText,
  contentType: optionalText,
});

// A pending message can omit attachments. Future fields must still be JSON when present.
const extraChatField = messageJsonSchema.optional();
const chatDisplayRow = z.object({
  id: text,
  position: nonnegative,
  type: text,
  time: text,
  data: displayData.catchall(extraChatField),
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

/** Name the ways Server can respond to a subscription. */
const update = z.enum({
  /** Add the saved event to the browser’s history. */
  event: 'event',
  /** The client has caught up with saved history. */
  ready: 'ready',
  /** The browser needs a fresh page before it can resume updates. */
  resync: 'resync',
  /** The subscription cannot continue. */
  refused: 'refused',
} as const);

const chatUpdateSchema = z.strictObject({
  version: protocolVersion,
  topic: conversationTopic,
  conversationId: text,
  type: update,
  position: nonnegative,
  generation: nonnegative,
  row: chatRowSchema.optional(),
  computerState: computerStateSchema.optional(),
  computerRecovered: flag.optional(),
  computerLostAt: timestamp.optional(),
  dispatcherReady: flag.optional(),
});

/** Use the checked conversation frame names when deciding whether to reload or clear a chat. */
export const chatUpdateKind = update.enum;

const budgetStop = 'budget_stop';
const excluded = z.never();
const absent = excluded.optional();
const budgetStopNotificationSchema = chatUpdateSchema.extend({
  type: z.literal(budgetStop),
  turnId: chatIdSchema,
  row: absent,
  computerState: absent,
  computerRecovered: absent,
  computerLostAt: absent,
  dispatcherReady: absent,
});

const reply = 'private_reply';
const privateFields = chatRowSchema.shape.data.pick({ text: true, turnId: true });
const privatePayload = privateFields.required();

/** Check private output against the conversation, turn and input that requested it. */
export const privateReplySchema = z.strictObject({
  version: protocolVersion,
  topic: conversationTopic,
  type: z.literal(reply),
  conversationId: chatIdSchema,
  turnId: chatIdSchema,
  threadId: chatIdSchema,
  generation: positive,
  inputGeneration: chatIdSchema,
  data: privatePayload.strict(),
});

const outputCleared = 'private_output_cleared';
const privateReplyPayloadFields = { data: true } as const;
const privateReplyIdentitySchema = privateReplySchema.omit(privateReplyPayloadFields);
const privateOutputClearedShape = { type: z.literal(outputCleared) };

/** Identify the private reply the browser must remove when its output is cleared. */
export const privateOutputClearedSchema = privateReplyIdentitySchema.extend(privateOutputClearedShape);

/** Accept an ordinary chat update or a budget stop tied to a specific turn. */
export const chatMessageSchema = z.union([chatUpdateSchema, budgetStopNotificationSchema]);

const earlierPosition = positive.nullable();

/** Check a page of chat rows and the position from which live updates can continue. */
export const chatFeedSchema = z.object({
  rows: z.array(chatRowSchema),
  position: nonnegative,
  generation: nonnegative,
  before: earlierPosition.optional(),
  computerState: computerStateSchema,
  computerRecovered: flag.optional(),
  computerLostAt: timestamp.optional(),
  dispatcherReady: flag.optional(),
});
