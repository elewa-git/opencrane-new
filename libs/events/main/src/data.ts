/** @file Check event data for the registry before an append or during replay. */
import { centsSchema, digestSchema, id, reasonCodeSchema } from '@opencrane/events-fields';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { artifactRefusalSchema } from './file-events.ts';
import { isToolCallText } from '@opencrane/events-tools-calls/text';
import { toolCallFields } from '@opencrane/events-tools-calls/dispatch';
import { routineApprovalBindingSchema } from './routine-approval.ts';
// Check the fields that projections and reactions read from these events.
// See docs/architecture/events.md for the identifiers and actors each one needs.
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

// --- Conversations and agent activity ----------------------------------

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

// --- Tools and approvals ---------------------------------------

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

// --- MCP catalogue and connections --------------------------------------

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
