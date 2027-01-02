/** @file Check the saved tool, account and review when a member must decide on one call. */
import { z } from 'zod';

import { digestSchema, id } from '@opencrane/events-fields';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import { routineApprovalBindingSchema } from './routine-approval.ts';

const integer = z.int();
const fieldName = z.string();
const allowedFieldName = fieldName.regex(/^[a-zA-Z][\w-]{0,63}$/u);
const missingNames = z.array(allowedFieldName);
const maximumMissingFields = 20;
const boundedNames = missingNames.max(maximumMissingFields);
const maximumReviewLength = 32_768;
const digestFormat = 'lossless-json-v1';

/** Bind the reviewed details to the exact call with the existing digest. */
export const toolApprovalRequestedDataSchema = z.strictObject({
  approvalId: id,
  conversationId: id,
  turnId: id,
  assistantId: id,
  requesterId: id,
  tool: id,
  serverId: id,
  toolRevision: digestSchema,
  schemaDigest: digestSchema,
  connectionId: id,
  profile: id,
  policySequence: integer.nonnegative(),
  dispatchBinding: digestSchema.optional(),
  digestVersion: z.literal(digestFormat),
  argumentsDigest: digestSchema,
  expiresAt: z.iso.datetime(),
  stepUp: z.boolean(),
  missingFields: boundedNames.optional(),
  review: storageSafeTextSchema.max(maximumReviewLength),
  reviewDigest: digestSchema,
  routine: routineApprovalBindingSchema.optional(),
});
