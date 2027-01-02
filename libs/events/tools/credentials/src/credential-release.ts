/** @file Check the evidence a tool call records when a credential was released. */
import { z } from 'zod';

import { requestReferenceSchema } from '@opencrane/events-fields';

import { CredentialOwner, credentialDigestSchema as digest, toolCallPurpose }
  from './credential-values.ts';

const text = z.string();
const id = text.regex(/^[\w:.-]{1,300}$/u);
const integer = z.int();
const positive = integer.positive();
const nonnegative = integer.nonnegative();

/** Read earlier audit records during replay. They cannot authorise a new call. */
export const legacyCredentialReleaseSchema = z.strictObject({
  requestId: requestReferenceSchema,
  permitId: id,
  connectionId: id,
  profileId: id,
  leaseId: id,
  generation: nonnegative,
});

/** Match a personal credential to one tool request, connection and lease. */
export const toolCredentialReleaseSchema = legacyCredentialReleaseSchema.extend({
  purpose: z.literal(toolCallPurpose),
  userId: id,
  ownerId: id,
  ownerKind: z.literal(CredentialOwner.Personal),
  assistantId: id,
  computerId: id,
  computerGeneration: positive,
  conversationId: id,
  turnId: id,
  threadId: id,
  serverId: id,
  toolName: id,
  generation: positive,
  profileRevision: positive,
  selectionRevision: positive,
  policyRevision: positive,
  argumentsDigest: digest,
  scopeDigest: digest,
  accountDigest: digest,
  issuedAt: nonnegative,
  expiresAt: positive,
});

/** Require the approved routine and company account for a company credential. */
export const companyCredentialReleaseSchema = toolCredentialReleaseSchema.extend({
  ownerKind: z.literal(CredentialOwner.Company),
  routineId: id,
  occurrenceId: id,
  companyAccountId: id,
  payingGroupId: id,
  connectionRevision: positive,
  schemaDigest: digest,
  toolRevision: digest,
  approvalId: digest,
  rootId: id,
  destinationDigest: digest,
});

/** Check the personal or company evidence attached to a current tool decision. */
export const credentialReleaseSchema = z.union([
  toolCredentialReleaseSchema,
  companyCredentialReleaseSchema,
]);
