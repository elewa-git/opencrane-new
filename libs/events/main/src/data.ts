import { hostedLocatorSchema, remoteLocatorSchema } from '@opencrane/events-tools-registration/locators';
import { centsSchema, digestSchema, hasNoNul, id, reasonCodeSchema } from '@opencrane/events-fields';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { AssistantKind, ConversationMode } from '@opencrane/events-conversations/modes';
import { assistantGrantSchema } from './assistant-grant.ts';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { artifactRefusalSchema } from './file-events.ts';
import { hostedCredentialContractSchema } from '@opencrane/events-tools-credentials/startup';
import { hostedImageInstallationSchema } from './hosted-image.ts';
import { optionalProviderTurnBindingSchema } from './turn-binding.ts';
import {
  groupConversationSchema,
  hasDirectParticipants,
} from '@opencrane/events-conversations/groups';
import {
  sharedChildConversationSchema,
  childParticipantAddedSchema,
  childParticipantRemovedSchema,
} from '@opencrane/events-conversations/children';
import { isToolCallText } from './tool-call.ts';
import { toolCallFields } from './tool-dispatch.ts';
export { assistantGrantSchema } from './assistant-grant.ts';
import { nativeDelegationBindingSchema, hasDistinctDelegationChild } from './delegation.ts';
import { routineApprovalBindingSchema } from './routine-approval.ts';
// Data schemas for every event type in the registry except the four
// examples in examples.ts. Each is built from what docs/architecture/events.md
// and plan.md say the event means: which ids it needs, who did it, and what a
// projection or reaction in the catalogue reads off it. Every schema is
// `.strict()`, so an extra field is rejected like a wrong one.
//
// Two security rules from events.md rule 5 are schema rules here, not prose:
// - conversation prose has bounded named fields; memory and personal answers stay encrypted;
// - tool arguments and commands travel only as a sha-256 digest, and
//   credentials only as a `secretRef`, never a token or password value.
import { z } from 'zod';

// Encrypted text is standard base64 (RFC 4648, "=" padded), never plaintext.
// A sentence fails outright (spaces, commas), base64url is refused so a
// hyphenated or underscored phrase cannot pass, and the minimum length refuses
// a short word. This is a shape check, not proof of encryption: one long plain
// word whose length is a multiple of 4 would pass. It catches accidents, not
// disguise; the real protection is that only the server encrypts and writes
// these events.
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
export const ciphertextSchema = z
  .string()
  .min(16, 'ciphertext must be real encrypted output (base64), not a placeholder or plaintext value')
  .regex(BASE64_PATTERN, 'ciphertext must be standard base64 with correct padding and no whitespace');

// --- Assistants and computers -----------------------------------------
// The "computer" stream is keyed by the assistant it belongs to (the
// Streams table: `computer-<assistant>`), because a computer's identity
// persists across Pod replacements; `computerId` below names the current
// Pod/claim, but the stream subject is always the assistant's id.

const maximumAssistantNameLength = 200;
const maximumAssistantGrants = 32;
const assistantText = z.string();
const trimmedName = assistantText.trim();
const nonEmptyName = trimmedName.min(1);
const boundedName = nonEmptyName.max(maximumAssistantNameLength);
const assistantName = boundedName.refine(hasNoNul);
const assistantGrants = z.array(assistantGrantSchema);
const nonEmptyGrants = assistantGrants.min(1);
const boundedGrants = nonEmptyGrants.max(maximumAssistantGrants);

/** Check the assistant owner, optional payer and initial grants before saving creation. */
export const assistantCreatedDataSchema = z.strictObject({
  assistantId: id,
  ownerId: id,
  kind: z.enum(Object.values(AssistantKind)),
  payingGroupId: id.optional(),
  name: assistantName.optional(),
  grants: boundedGrants.optional(),
});

export const assistantSettingsChangedDataSchema = z
  .object({
    assistantId: id,
    changedBy: id,
    active: z.boolean().optional(),
    changedFields: z.array(z.enum(['model', 'persona', 'tools', 'active'])).min(1),
  })
  .strict();

// --- Conversations and agent activity ----------------------------------

const routinePreparationSchema = z.strictObject({
  routineId: id, occurrenceId: id, claimId: id,
  claimPosition: z.int().positive(), workerId: id,
});

const assistantMode = z.literal(ConversationMode.Assistant);
const assistantSession = z.strictObject({
  conversationId: id,
  assistantId: id,
  createdBy: id,
  mode: assistantMode.default(ConversationMode.Assistant),
  payingGroupId: id.optional(),
  routinePreparation: routinePreparationSchema.optional(),
});
const directChatSize = 2;
const participantList = z.array(id);
const directConversation = z.strictObject({
  conversationId: id,
  createdBy: id,
  mode: z.literal(ConversationMode.Colleague),
  participantIds: participantList.length(directChatSize),
});

/** Restore the mode of an earlier assistant session and require a mode for every human chat. */
export const conversationCreatedDataSchema = z.union([
  groupConversationSchema,
  sharedChildConversationSchema,
  assistantSession,
  directConversation.refine(hasDirectParticipants, 'Direct conversations require two distinct people'),
]);

type ConversationCreation = z.infer<typeof conversationCreatedDataSchema>;
/** List the original audience for an assistant session, child conversation or human chat. */
export function conversationParticipantIds(created: ConversationCreation): string[]
{
  if ('contextKind' in created) {
    type InitialJoin = (typeof created.initialJoins)[number];

    /** Return only the member identifier from the saved parent join. */
    function participantId(join: InitialJoin)
    {
      return join.participantId;
    }
    return created.initialJoins.map(participantId);
  }
  if (created.mode === ConversationMode.Assistant) {
    return [created.createdBy];
  }
  return created.participantIds;
}

export const participantAddedDataSchema = z.union([
  z.object({ conversationId: id, participantId: id, addedBy: id }).strict(),
  childParticipantAddedSchema,
]);

export const participantRemovedDataSchema = z.union([
  z.object({ conversationId: id, participantId: id, removedBy: id }).strict(),
  childParticipantRemovedSchema,
]);

export const agentNativeConsentRefusedDataSchema = z.object({
  conversationId: toolCallFields.conversationId, turnId: toolCallFields.turnId,
  nativeRequestId: z.string().refine(isToolCallText),
  serverName: z.string().refine(isToolCallText), serverId: toolCallFields.serverId.optional(),
  reason: z.literal('unsupported_native_consent'),
}).strict();

export const agentToolCallStartedDataSchema = z.object(toolCallFields).strict();
export const agentToolCallFinishedDataSchema = z.object({
  ...toolCallFields,
  status: z.enum(['completed', 'failed']),
  durationMs: z.int().nonnegative().optional(),
}).strict();

export const agentFileChangedDataSchema = z
  .object({
    conversationId: id,
    turnId: id,
    path: id,
    changeType: z.enum(['created', 'modified', 'deleted']),
    reason: artifactRefusalSchema.optional(),
  })
  .strict();

export const conversationClosedDataSchema = z
  .object({ conversationId: id, closedBy: id })
  .strict();

// --- Tools, approvals and effects ---------------------------------------

// Bind the reviewed details to the exact call with the existing digest.
export const toolApprovalRequestedDataSchema = z.object({
  approvalId: id, conversationId: id, turnId: id, assistantId: id, requesterId: id,
  tool: id, serverId: id, toolRevision: digestSchema, schemaDigest: digestSchema,
  connectionId: id, profile: id, policySequence: z.int().nonnegative(),
  dispatchBinding: digestSchema.optional(),
  digestVersion: z.literal('lossless-json-v1'), argumentsDigest: digestSchema,
  expiresAt: z.iso.datetime(), stepUp: z.boolean(),
  missingFields: z.array(z.string().regex(/^[a-zA-Z][\w-]{0,63}$/u)).max(20).optional(),
  review: storageSafeTextSchema.max(32768), reviewDigest: digestSchema,
  routine: routineApprovalBindingSchema.optional(),
}).strict();

export const effectUncertainDataSchema = z
  .object({ permitId: id, computerId: id, reason: z.enum(['settle_timeout', 'computer_lost', 'unknown_tariff', 'missing_usage', 'transport_failure']) })
  .strict();

// Evidence contains opaque receipt ids and hashes, never raw provider bodies or credentials.
const evidenceFields = { reference: recordIdSchema, digest: digestSchema };
export const effectResolvedDataSchema = z.object({
  permitId: id, reservationId: id, resolvedBy: id, outcome: z.enum(['settled', 'released']), settledCents: centsSchema,
  evidence: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('provider_receipt'), ...evidenceFields, amountCents: centsSchema }).strict(),
    z.object({ kind: z.literal('dispatch_record'), ...evidenceFields, notDispatched: z.literal(true) }).strict(),
  ])).min(1).max(10),
}).strict().refine(d => d.outcome !== 'released' || d.settledCents === 0, 'Released calls have no cost');

// --- MCP catalogue and connections --------------------------------------

const mcpServerRegisteredFields = { serverId: id, registeredBy: id, catalogueRef: id.optional() };
const remoteRegistration = z.strictObject({
  kind: z.literal(ToolServerSource.Remote),
  locator: remoteLocatorSchema,
  ...mcpServerRegisteredFields,
});
const hostedRegistration = z.strictObject({
  kind: z.literal(ToolServerSource.Hosted),
  locator: hostedLocatorSchema,
  credentialContract: hostedCredentialContractSchema.optional(),
  installation: hostedImageInstallationSchema.optional(),
  ...mcpServerRegisteredFields,
});

/** Select the locator and installation checks using the recorded source of this tool server. */
export const mcpServerRegisteredDataSchema = z.discriminatedUnion('kind', [
  remoteRegistration,
  hostedRegistration.refine(credentialFreeInstallation),
]);

/** A hosted installation cannot also declare an alternative source of credentials. */
function credentialFreeInstallation(data: z.infer<typeof hostedRegistration>): boolean
{
  return data.installation === undefined || data.credentialContract === undefined;
}

export const mcpDispatchAdmittedDataSchema = z.strictObject({
  serverId: recordIdSchema,
  connectionId: recordIdSchema, requestId: id,
  toolName: z.string().min(1).max(200), toolRevision: digestSchema,
  schemaDigest: digestSchema, generation: recordIdSchema,
});

// --- Company brain -------------------------------------------------------

export const memoryConsolidatedDataSchema = z
  .object({ scopeId: id, consolidationId: id, memoryIds: z.array(id).min(1) })
  .strict();

export const scopePromotionRequestedDataSchema = z
  .object({ scopeId: id, targetScopeId: id, requestedBy: id })
  .strict();

export const scopePromotedDataSchema = z
  .object({ scopeId: id, targetScopeId: id, approvedBy: id })
  .strict();

// --- Routines and delegation ----------------------------------------------

export { delegationStartedDataSchema, delegationCompletedDataSchema } from './delegation.ts';

// --- Security --------------------------------------------------------------

export const securityAlertRaisedDataSchema = z
  .object({
    alertId: id,
    severity: z.enum(['low', 'medium', 'high', 'critical']),
    reason: reasonCodeSchema,
    overrun: z.object({ model: id, reservedCents: centsSchema, settledCents: centsSchema }).strict().optional(),
    decision: z.object({ outcome: z.literal('deny'), requesterId: id.optional(), assistantId: id.optional(),
      contextDigest: digestSchema }).strict().optional(),
  })
  .strict();

// Let only the server start or close turns that affect computer suspension. Reports cannot
// claim this authority.
const computerTurnStartedFieldsSchema = optionalProviderTurnBindingSchema.safeExtend({
  assistantId: id, computerId: id, conversationId: id, turnId: id, threadId: id,
  messageId: id.optional(), rootId: id.optional(),
  requesterId: id, task: z.literal('chat_turn'), payingGroupId: id.optional(),
  chatGptPlanRef: digestSchema.optional(),
  executionMode: z.enum(['restricted', 'memory_free']).optional(),
  sharingClass: z.literal('shared_only').optional(),
  model: id.optional(),
});
const chatTurnStarted = computerTurnStartedFieldsSchema
  .refine(hasProviderTurnModel, 'Provider turns require a model');
const nativeTurnStarted = optionalProviderTurnBindingSchema.safeExtend({
  ...nativeDelegationBindingSchema.shape, task: z.literal('native_descendant'),
  executionMode: z.enum(['restricted', 'memory_free']).optional(), model: id.optional(),
}).refine(hasProviderTurnModel, 'Provider turns require a model')
  .refine(hasDistinctDelegationChild, 'A child cannot be its own parent or root');
export const computerTurnStartedDataSchema = z.union([chatTurnStarted, nativeTurnStarted]);

function hasProviderTurnModel(data: { providerId?: string | undefined; model?: string | undefined }) {
  return (data.providerId === undefined) === (data.model === undefined);
}

const computerTurnClosedFieldsSchema = optionalProviderTurnBindingSchema.safeExtend({
  ...computerTurnStartedFieldsSchema.shape,
  threadId: id.optional(), status: z.enum(['completed', 'failed']),
  budgetStopId: id.optional(),
  nativeTermination: z.literal('turn_completed').optional(),
});
const chatTurnClosed = computerTurnClosedFieldsSchema
  .refine(hasProviderTurnModel, 'Provider turns require a model');
const nativeTurnClosed = nativeTurnStarted.safeExtend({
  status: z.enum(['completed', 'failed', 'cancelled']),
});
export const computerTurnClosedDataSchema = z.union([chatTurnClosed, nativeTurnClosed]);
