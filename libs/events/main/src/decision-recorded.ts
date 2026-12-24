/** @file Check the permission result saved before a model, tool or network request proceeds. */
import { z } from 'zod';

import { DecisionOutcome, DecisionRoute } from '@opencrane/events-decisions';
import { digestSchema, id, reasonCodeSchema } from '@opencrane/events-fields';
import { credentialReleaseSchema } from '@opencrane/events-tools-credentials/release';

import { isToolCallText } from './tool-call.ts';

/**
 * Record the admission decision separately from the later dispatch result.
 * Leave identity fields absent when the caller could not be verified.
 */
export const decisionRecordedDataSchema = z.object({
  callId: z.string().refine(isToolCallText).optional(),
  logicalRequestId: digestSchema.optional(), serverId: id.optional(), toolName: id.optional(),
  requestId: id, requesterId: id.optional(), assistantId: id.optional(),
  conversationId: id.optional(), turnId: id.optional(), permitId: id.optional(),
  route: z.enum(DecisionRoute),
  outcome: z.enum(DecisionOutcome),
  reason: reasonCodeSchema, contextDigest: digestSchema,
  release: credentialReleaseSchema.optional(),
}).strict();
