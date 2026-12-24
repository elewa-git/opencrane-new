import { z } from 'zod';
import {
  modelAccessResponseSchema, modelAccessGrantSchema, modelAccessChangeSchema,
  modelAccessCommandSchema,
} from '@opencrane/protocol-models-access';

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

export const initialReviewAudienceSchema = z.object({
  serverId: z.string(),
  complete: z.boolean(),
  projection: reviewProjectionSchema,
  grants: z.array(reviewGrantSchema),
});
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
export const toolAudienceSchema = accessFieldsSchema.extend({
  serverId: z.string(), complete: z.boolean(), grantTotal: nullableNumber,
  projection: accessProjectionSchema, grants: boundedGrantsSchema,
});
const changeFieldsSchema = modelAccessChangeSchema.omit({ modelId: true });
export const toolAudienceChangeSchema = changeFieldsSchema.extend({ serverId: z.string() });
export const toolAudienceReferenceSchema = modelAccessCommandSchema.pick({ commandId: true, action: true });
export const toolAudienceStatusSchema = z.object({ status: z.string() });

export type ToolAudience = z.infer<typeof toolAudienceSchema>;
export type ToolAudienceReference = z.infer<typeof toolAudienceReferenceSchema>;
