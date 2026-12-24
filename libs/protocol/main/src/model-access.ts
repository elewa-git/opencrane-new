/** @file Check model grants, recipient searches and access changes sent between Web and Server. */
import { z } from 'zod';

import { recordIdSchema as id } from '@opencrane/events-fields/ids';
import {
  grantActionSchema, grantEventTypeSchema, grantStateSchema,
} from '@opencrane/events-grants/changes';
import { granteeKindSchema, grantSourceSchema } from '@opencrane/events-grants/recipients';
import { providerModelIdSchema as modelId } from '@opencrane/events-models-providers/ids';
import {
  appendStatusSchema, projectionProgressSchema, projectionState,
} from '@opencrane/protocol-record-receipts/progress';

const maximumNameLength = 200;
const maximumGrantRows = 100;
const maximumPageSize = 100;
const defaultPageSize = 50;
/** Keep a missing provider check distinct from an explicit refusal. */
const notAvailableYet = 'not_available_yet';
const unavailable = z.strictObject({ status: z.literal(notAvailableYet) });
const text = z.string();
const nonEmptyText = text.min(1);
const displayName = nonEmptyText.max(maximumNameLength);
const integer = z.int();
const count = integer.nonnegative();
const eventSequence = integer.positive();
const projectionPosition = z.strictObject({
  content: projectionState,
  sequence: count,
});

/** Check which recipient a saved grant names and whether the change has taken effect. */
export const modelAccessGrantSchema = z.strictObject({
  granteeKind: granteeKindSchema,
  granteeId: id,
  displayName,
  source: grantSourceSchema,
  state: grantStateSchema,
  eventId: id,
  eventTime: z.iso.datetime(),
  sequence: eventSequence,
  projection: projectionState,
});

const grantRows = z.array(modelAccessGrantSchema);

/** Describe the saved grants and the checks still needed before a model can be used. */
export const modelAccessResponseSchema = z.strictObject({
  modelId,
  expectedSequence: count,
  loadedAt: z.iso.datetime(),
  canManage: z.boolean(),
  grants: grantRows.max(maximumGrantRows),
  grantTotal: count,
  explanations: z.strictObject({
    configuredUses: unavailable,
  }),
  availability: z.strictObject({
    registrySupported: z.boolean(),
    selectedConnection: unavailable,
    enabledModel: unavailable,
    connection: unavailable,
    key: unavailable,
    verification: unavailable,
  }),
  projection: projectionPosition,
});

const pageNumber = z.coerce.number();
const wholePageSize = pageNumber.int();
const positivePageSize = wholePageSize.min(1);
const pageSize = positivePageSize.max(maximumPageSize);

/** Select one page of possible recipients of a model grant. */
export const modelAccessCandidatesQuerySchema = z.strictObject({
  kind: granteeKindSchema,
  after: id.optional(),
  limit: pageSize.default(defaultPageSize),
});

/** Identify one recipient the administrator can choose. */
export const modelAccessCandidateSchema = z.strictObject({
  id,
  displayName,
  memberCount: count.optional(),
});

/** Include the next page and the point reached by the list of recipients. */
export const modelAccessCandidatesResponseSchema = z.strictObject({
  rows: z.array(modelAccessCandidateSchema),
  next: id.nullable(),
  loadedAt: z.iso.datetime(),
  projection: projectionPosition,
});

/** Describe a checked reply about access to one model. */
export type ModelAccessResponse = z.infer<typeof modelAccessResponseSchema>;
/** Describe one checked page of possible recipients. */
export type ModelAccessCandidatesResponse = z.infer<typeof modelAccessCandidatesResponseSchema>;

/** Require an explicit recipient and expected sequence for an access change. */
export const modelAccessCommandSchema = z.strictObject({
  commandId: id,
  expectedSequence: count,
  action: grantActionSchema,
  granteeKind: granteeKindSchema,
  granteeId: id,
});

/** Confirm which grant change was recorded and where to find it. */
export const modelAccessReceiptSchema = z.strictObject({
  status: appendStatusSchema,
  modelId,
  commandId: id,
  operation: grantEventTypeSchema,
  sequence: eventSequence,
  changeId: id,
});

// Preserve a refusal's optional reason. Only the strict receipt can supply an operation.
const failureSchema = z.object({ status: text, reason: text.optional() });

/** A status alone cannot confirm a grant, even when the server says it was appended. */
export const modelAccessWriteReplySchema = z.union([modelAccessReceiptSchema, failureSchema]);

/** Report how far access checks have caught up with the saved grant change. */
export const modelAccessChangeSchema = modelAccessReceiptSchema.extend({
  currentSequence: count,
  projection: z.strictObject(projectionProgressSchema.shape),
});
