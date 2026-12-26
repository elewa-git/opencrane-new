/** @file Check the saved tool, account and review when a member must decide on one call. */
import { z } from 'zod';

import { digestSchema, id } from '@opencrane/events-fields';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import { routineApprovalBindingSchema } from './routine-approval.ts';

/** Bind the reviewed details to the exact call with the existing digest. */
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
