/** @file Check the evidence a tool call records when a credential was released. */
import { z } from 'zod';

const id = z.string().regex(/^[\w:.-]{1,300}$/u);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
/** Read earlier audit records during replay. They cannot authorise a new call. */
export const legacyCredentialReleaseSchema = z.strictObject({
  requestId: id, permitId: id, connectionId: id, profileId: id, leaseId: id,
  generation: z.int().nonnegative(),
});

// Keep the old record readable without treating its missing bindings as permission.
/** Match a personal credential to one tool request, connection and lease. */
export const toolCredentialReleaseSchema = legacyCredentialReleaseSchema.extend({
  purpose: z.literal('tool_call'), userId: id, ownerId: id, ownerKind: z.literal('personal'),
  assistantId: id, computerId: id, computerGeneration: z.int().positive(),
  conversationId: id, turnId: id, threadId: id, serverId: id, toolName: id,
  generation: z.int().positive(), profileRevision: z.int().positive(),
  selectionRevision: z.int().positive(), policyRevision: z.int().positive(),
  argumentsDigest: digest, scopeDigest: digest, accountDigest: digest,
  issuedAt: z.int().nonnegative(), expiresAt: z.int().positive(),
});

/** Require the approved routine and company account for a company credential. */
export const companyCredentialReleaseSchema = toolCredentialReleaseSchema.extend({
  ownerKind: z.literal('company'), routineId: id, occurrenceId: id,
  companyAccountId: id, payingGroupId: id, connectionRevision: z.int().positive(),
  schemaDigest: digest, toolRevision: digest, approvalId: digest,
  rootId: id, destinationDigest: digest,
});
/** Check the personal or company evidence attached to a current tool decision. */
export const credentialReleaseSchema = z.union([
  toolCredentialReleaseSchema, companyCredentialReleaseSchema,
]);
