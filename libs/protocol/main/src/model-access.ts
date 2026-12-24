/** @file Check model grants, recipient searches and access changes sent between Web and Server. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { grantEventTypeSchema, grantStateSchema } from '@opencrane/events-grants/changes';
import { granteeKindSchema } from '@opencrane/events-grants/recipients';
import { z } from 'zod';

const id = recordIdSchema;
const modelId = z.string().regex(/^[\w.-]{1,200}$/u);
const projectionState = z.object({
  content: z.enum(['current', 'applying']),
  sequence: z.int().nonnegative(),
}).strict();

/** Check which recipient a saved grant names and whether the change has taken effect. */
export const modelAccessGrantSchema = z.strictObject({
  granteeKind: granteeKindSchema,
  granteeId: id,
  displayName: z.string().min(1).max(200),
  source: z.enum(['direct', 'group', 'assistant']),
  state: grantStateSchema,
  eventId: id,
  eventTime: z.iso.datetime(),
  sequence: z.int().positive(),
  projection: z.enum(['current', 'applying']),
});

/** Describe the saved grants and the checks still needed before a model can be used. */
export const modelAccessResponseSchema = z.object({
  modelId,
  expectedSequence: z.int().nonnegative(),
  loadedAt: z.iso.datetime(),
  canManage: z.boolean(),
  grants: z.array(modelAccessGrantSchema).max(100),
  grantTotal: z.int().nonnegative(),
  explanations: z.object({
    configuredUses: z.object({ status: z.literal('not_available_yet') }).strict(),
  }).strict(),
  availability: z.object({
    registrySupported: z.boolean(),
    selectedConnection: z.object({ status: z.literal('not_available_yet') }).strict(),
    enabledModel: z.object({ status: z.literal('not_available_yet') }).strict(),
    connection: z.object({ status: z.literal('not_available_yet') }).strict(),
    key: z.object({ status: z.literal('not_available_yet') }).strict(),
    verification: z.object({ status: z.literal('not_available_yet') }).strict(),
  }).strict(),
  projection: projectionState,
}).strict();

/** Select one page of possible recipients of a model grant. */
export const modelAccessCandidatesQuerySchema = z.strictObject({
  kind: granteeKindSchema,
  after: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Identify one recipient the administrator can choose. */
export const modelAccessCandidateSchema = z.object({
  id,
  displayName: z.string().min(1).max(200),
  memberCount: z.int().nonnegative().optional(),
}).strict();

/** Include the next page and the point reached by the list of recipients. */
export const modelAccessCandidatesResponseSchema = z.object({
  rows: z.array(modelAccessCandidateSchema),
  next: id.nullable(),
  loadedAt: z.iso.datetime(),
  projection: projectionState,
}).strict();

/** Describe a checked reply about access to one model. */
export type ModelAccessResponse = z.infer<typeof modelAccessResponseSchema>;
/** Describe one checked page of possible recipients. */
export type ModelAccessCandidatesResponse = z.infer<typeof modelAccessCandidatesResponseSchema>;

/** Require an explicit recipient and expected sequence for an access change. */
export const modelAccessCommandSchema = z.strictObject({
  commandId: id,
  expectedSequence: z.int().nonnegative(),
  action: z.enum(['grant', 'revoke']),
  granteeKind: granteeKindSchema,
  granteeId: id,
});

/** Confirm which grant change was recorded and where to find it. */
export const modelAccessReceiptSchema = z.strictObject({
  status: z.literal('appended'),
  modelId,
  commandId: id,
  operation: grantEventTypeSchema,
  sequence: z.int().positive(),
  changeId: id,
});

// Preserve a refusal's optional reason. Only the strict receipt can supply an operation.
const failureSchema = z.object({ status: z.string(), reason: z.string().optional() });

/** A status alone cannot confirm a grant, even when the server says it was appended. */
export const modelAccessWriteReplySchema = z.union([modelAccessReceiptSchema, failureSchema]);

/** Report how far access checks have caught up with the saved grant change. */
export const modelAccessChangeSchema = modelAccessReceiptSchema.extend({
  currentSequence: z.int().nonnegative(),
  projection: z.object({
    content: z.enum(['current', 'applying']),
    iam: z.enum(['current', 'applying']),
  }).strict(),
}).strict();
