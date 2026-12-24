/** @file Check grant replies before Web edits tool access or confirms a first publication. */

import { z } from 'zod';
import {
  modelAccessResponseSchema, modelAccessGrantSchema, modelAccessChangeSchema,
  modelAccessCommandSchema,
} from '@opencrane/protocol-models-access';

/** Limit the tool name accepted when asking why someone has access. */
export const toolExplanationNamePattern = /^[A-Za-z0-9_.-]{1,100}$/u;

// First publication needs the current grants, even when the editor would still show progress.
const reviewProjectionSchema = z.object({
  content: z.literal('current'),
  iam: z.literal('current'),
});

const reviewGrantSchema = modelAccessGrantSchema.extend({
  membershipStatus: z.enum(['joined', 'invited', 'departed', 'unknown']).nullable(),
  iam: z.literal('current'),
});

/** Require current content and permissions before the admin confirms the audience. */
export const initialReviewAudienceSchema = z.object({
  serverId: z.string(),
  complete: z.boolean(),
  projection: reviewProjectionSchema,
  grants: z.array(reviewGrantSchema),
});
/** Describe the checked list for the first publication. */
export type InitialReviewAudience = z.infer<typeof initialReviewAudienceSchema>;

// The editor can show up to 100 entries while permission changes are still applying.
const progress = z.enum(['current', 'applying']);
const nullableText = z.string().nullable();
const nullableNumber = z.number().nullable();
const accessProjectionSchema = z.object({ content: progress, iam: progress, sequence: z.number() });
const audienceGrantSchema = modelAccessGrantSchema.extend({
  iam: progress, membershipStatus: nullableText,
});
const audienceGrantsSchema = z.array(audienceGrantSchema);
const boundedGrantsSchema = audienceGrantsSchema.max(100);
const accessFieldsSchema = modelAccessResponseSchema.pick({
  expectedSequence: true, loadedAt: true, canManage: true,
});
/** Check a page of grants while earlier changes may still be applying. */
export const toolAudienceSchema = accessFieldsSchema.extend({
  serverId: z.string(), complete: z.boolean(), grantTotal: nullableNumber,
  projection: accessProjectionSchema, grants: boundedGrantsSchema,
});
const changeFieldsSchema = modelAccessChangeSchema.omit({ modelId: true });
/** Tie a permission receipt to the tool server named in the request. */
export const toolAudienceChangeSchema = changeFieldsSchema.extend({ serverId: z.string() });
/** Retain only the command and action needed to check a lost reply. */
export const toolAudienceReferenceSchema = modelAccessCommandSchema.pick({ commandId: true, action: true });
/** Read the outcome without retaining additional private details. */
export const toolAudienceStatusSchema = z.object({ status: z.string() });

/** Describe the grants an admin can inspect or edit. */
export type ToolAudience = z.infer<typeof toolAudienceSchema>;
/** Identify an outstanding permission change in this browser. */
export type ToolAudienceReference = z.infer<typeof toolAudienceReferenceSchema>;
