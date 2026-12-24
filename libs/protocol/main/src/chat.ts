import { z } from 'zod';
import { messageJsonSchema } from './message-json.ts';
import { memberHeaderSchema } from './members.ts';
import { chatGptAccountSchema, chatGptUsageSchema } from './chatgpt.ts';
import {
  agentNativeConsentRefusedDataSchema,
  agentToolCallFinishedDataSchema,
  commandActivityLabelSchema,
  conversationCreatedDataSchema,
  providerModelIdSchema,
} from '@opencrane/events';
import { hasDirectParticipants } from '@opencrane/events-conversations/groups';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { decisionRecordedDataSchema } from '@opencrane/events/decision-recorded';
import { toolDispatchRecordedDataSchema } from '@opencrane/events/tool-dispatch';
import { ConversationEventType } from '@opencrane/events/chat-event-type';
import { DecisionEventType } from '@opencrane/events-decisions';
import { ComputerReportType } from '@opencrane/events-conversations-reports';

export const computerStateSchema = z.enum(['ready', 'starting', 'recovering', 'not_applicable']);
export type ComputerState = z.infer<typeof computerStateSchema>;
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
export const privateOutputClearedSchema = privateReplyIdentitySchema.extend(privateOutputClearedShape);
export const chatMessageSchema = z.union([chatUpdateSchema, budgetStopNotificationSchema]);

export const chatFeedSchema = z.object({
  rows: z.array(chatRowSchema), position: z.int().nonnegative(), generation: z.int().nonnegative(),
  before: z.int().positive().nullable().optional(),
  computerState: computerStateSchema, computerRecovered: z.boolean().optional(),
  computerLostAt: z.string().datetime().optional(),
  dispatcherReady: z.boolean().optional(),
});
export const memoryAdmissionSchema = z.object({
  state: z.literal('disabled'),
  failing: z.array(z.string()),
}).strict();
export type MemoryAdmission = z.infer<typeof memoryAdmissionSchema>;
const conversationDisplay = {
  kind: z.literal('conversation').optional(),
  conversationId: z.string(), createdBy: z.string(), createdAt: z.string(),
  title: z.string().optional(),
  status: z.enum(['open', 'working', 'done', 'closed', 'failed', 'stopped', 'lost']).optional(),
  joinEventId: chatIdSchema.optional(), archived: z.boolean().optional(),
  archivePosition: z.int().nonnegative().optional(),
  throughPosition: z.int().nonnegative().optional(), throughEventId: chatIdSchema.optional(),
  canClose: z.boolean().optional(),
};
const chatConversationSchema = z.union([
  z.object({
    ...conversationDisplay, assistantId: z.string(), payingGroupId: z.string().optional(),
    assistantKind: z.enum(['personal', 'team']).optional(),
    mode: z.literal('agent_session').default('agent_session'),
  }).strict(),
  z.object({
    ...conversationDisplay, mode: z.literal('direct'),
    participantIds: z.array(z.string()).length(2),
  }).strict().refine(hasDirectParticipants),
  z.object({
    ...conversationDisplay, mode: z.literal('group'), createdBy: z.string().optional(),
    participantIds: z.array(z.string()),
    groupId: z.string().optional(), groupSnapshotPosition: z.int().nonnegative().optional(),
  }).strict(),
]);
export const welcomeListRowSchema = z.strictObject({
  kind: z.literal('welcome'), welcomeId: chatIdSchema, route: z.literal('/welcome'),
  title: z.literal('Welcome'), createdAt: z.string().datetime(),
  activityAt: z.string().datetime(), unread: z.literal(0),
  archived: z.boolean(), archivePosition: z.int().nonnegative(),
});
export type WelcomeListRow = z.infer<typeof welcomeListRowSchema>;
export const chatListWithWelcomeSchema = z.object({ rows: z.array(z.union([
  chatConversationSchema, welcomeListRowSchema,
])), nextCursor: z.string().max(2000).nullable().optional() });
export type ChatConversation = z.infer<typeof chatConversationSchema>;
type ListRow = z.infer<typeof chatListWithWelcomeSchema>['rows'][number];
function isConversationRow(row: ListRow): row is ChatConversation {
  return row.kind !== 'welcome';
}
/** Let a reader restart once after a saved change has invalidated its page cursor. */
export const chatListChangedSchema = z.object({ status: z.literal('list_changed') });

export const chatListSchema = chatListWithWelcomeSchema.transform(function legacyChatRows(reply) {
  const rows = reply.rows.filter(isConversationRow);
  return { ...reply, rows };
});
export const chatColleaguesSchema = z.object({
  rows: z.array(z.object({ memberId: z.string(), displayName: z.string().nullable() }).strict()),
  next: z.string().nullable(),
}).strict();
export const chatGroupsSchema = z.object({
  rows: z.array(z.object({ groupId: z.string(), name: z.string() }).strict()),
  next: z.string().nullable(),
}).strict();
export const chatGroupSnapshotSchema = z.object({
  groupId: z.string(), name: z.string(), position: z.int().nonnegative(),
  members: chatColleaguesSchema.shape.rows,
}).strict();
export const chatChangeSchema = z.object({
  status: z.literal('appended'), conversationId: z.string(), commandId: z.string(),
  type: z.string(), sequence: z.int().positive(),
  projection: z.object({
    content: z.enum(['current', 'applying']), iam: z.enum(['current', 'applying']),
  }).strict(),
}).strict();
export const chatGptPlanRefusalSchema = z.strictObject({
  conversationId: chatIdSchema,
  turnId: chatIdSchema,
  reason: z.enum(['usage_limit', 'rate_limited', 'usage_unavailable', 'uncertain']),
});
export type ChatGptPlanRefusal = z.infer<typeof chatGptPlanRefusalSchema>;
export const chatGptPlanOfferIdSchema = z.string().regex(/^[0-9a-f]{64}$/u);
const planOffer = chatGptAccountSchema.extend({
  offerId: chatGptPlanOfferIdSchema,
  organisationLimitReached: z.boolean(),
  personalModel: providerModelIdSchema.optional(),
  organisationModel: providerModelIdSchema.optional(),
  usage: chatGptUsageSchema.optional(),
  refusal: chatGptPlanRefusalSchema.optional(),
});
export const chatContextSchema = z.object({
  memberId: z.string(), displayName: z.string().nullable().optional(),
  role: memberHeaderSchema.shape.role.optional(),
  personalConnections: z.boolean().optional(),
  chatGptPlan: planOffer.optional(),
  chatGptTrial: planOffer.optional(),
  personalChatIssue: z.enum(['welcome', 'unassigned', 'provider', 'model_access',
    'spending', 'unavailable', 'read_only']).optional(),
  assistantId: z.string().nullable(), memoryAdmission: memoryAdmissionSchema.optional(),
});
export type ChatContext = z.infer<typeof chatContextSchema>;
export type ChatRow = z.infer<typeof chatRowSchema>;

/** A title is a display of the first message, never separately stored business state. */
export function sessionSlug(text: string): string {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 4).join('-').slice(0, 24).replace(/-+$/, '') || 'personal-session';
}


export const chatParticipantCommandSchema = z.union([
  z.strictObject({ id: chatIdSchema, action: z.literal('add'),
    participantId: chatIdSchema, expectedAccessPosition: z.int().nonnegative(),
    historyReleaseAcknowledged: z.literal(true) }),
  z.strictObject({ id: chatIdSchema, action: z.enum(['add', 'remove']),
    participantId: chatIdSchema, expectedAccessPosition: z.int().nonnegative() }),
  z.strictObject({ id: chatIdSchema, action: z.literal('leave'),
    expectedAccessPosition: z.int().nonnegative() }),
]);
export const chatParticipantsSchema = z.strictObject({
  rows: z.array(z.strictObject({ memberId: chatIdSchema, displayName: z.string().nullable() })),
  joinPosition: z.int().positive(), accessPosition: z.int().positive(),
  canManage: z.boolean(), canLeave: z.boolean(),
});

export const chatStateCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({ id: chatIdSchema, action: z.literal('archive'),
    joinEventId: chatIdSchema, archived: z.boolean(), expectedArchivePosition: z.int().nonnegative() }),
  z.strictObject({ id: chatIdSchema, action: z.literal('read'), joinEventId: chatIdSchema,
    throughPosition: z.int().positive(), throughEventId: chatIdSchema }),
]);

export const chatOriginSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('linked'), parentConversationId: chatIdSchema,
    parentTitle: z.string(), sourceMessageId: chatIdSchema, sourcePosition: z.int().positive() }),
  z.strictObject({ status: z.literal('restricted') }),
]);

const messageRefusalSchema = z.strictObject({
  status: z.literal('refused'), reason: z.enum(['welcome_required', 'personal_plan_refused']),
});

export { messageRefusalSchema as chatMessageRefusalSchema };

const savedMessageFields = {
  status: chatChangeSchema.shape.status,
  commandId: chatChangeSchema.shape.commandId,
};

/** Confirm the original message after a lost response without depending on projection progress. */
export const savedChatMessageSchema = z.object(savedMessageFields);
