/** @file Check grant replies before Web edits tool access or confirms a first publication. */

import { z } from 'zod';
import {
  modelAccessResponseSchema, modelAccessGrantSchema, modelAccessChangeSchema,
  modelAccessCommandSchema,
} from '@opencrane/protocol-models-access';
import {
  projectionProgressSchema, projectionState,
} from '@opencrane/protocol-record-receipts/progress';
import { toolGrantMembershipSchema } from './membership.ts';

/** Limit the tool name accepted when asking why someone has access. */
export const toolExplanationNamePattern = /^[A-Za-z0-9_.-]{1,100}$/u;

// First publication needs current grants even while the editor can show pending changes.
const current = z.literal(projectionState.enum.current);
const reviewProjectionSchema = z.object({
  content: current,
  iam: current,
});
const reviewGrantSchema = modelAccessGrantSchema.extend({
  membershipStatus: toolGrantMembershipSchema,
  iam: current,
});

/** Require current content and permissions before the admin confirms the audience. */
export const initialReviewAudienceSchema = z.object({
  serverId: z.string(),
  complete: z.boolean(),
  projection: reviewProjectionSchema,
  grants: z.array(reviewGrantSchema),
});

// Editing uses one page. First publication checks the full list.
const maximumPageGrants = 100;
const text = z.string();
const count = z.number();
const nullableText = text.nullable();
const nullableNumber = count.nullable();
const accessProjectionSchema = projectionProgressSchema.extend({ sequence: count });
const audienceGrantSchema = modelAccessGrantSchema.extend({
  iam: projectionState,
  membershipStatus: nullableText,
});
const audienceGrantsSchema = z.array(audienceGrantSchema);
const boundedGrantsSchema = audienceGrantsSchema.max(maximumPageGrants);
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
export const toolAudienceReferenceSchema = modelAccessCommandSchema.pick({
  commandId: true,
  action: true,
});
/** Read the outcome without retaining additional private details. */
export const toolAudienceStatusSchema = z.object({ status: z.string() });
