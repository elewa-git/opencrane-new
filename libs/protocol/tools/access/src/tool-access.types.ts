/** @file Describe the validated permission lists and the reference Web keeps for a lost reply. */
import type { z } from 'zod';

import type {
  initialReviewAudienceSchema, toolAudienceSchema, toolAudienceReferenceSchema,
} from './tool-access.ts';

/** Describe the checked list for the first publication. */
export type InitialReviewAudience = z.infer<typeof initialReviewAudienceSchema>;

/** Describe the grants an admin can inspect or edit. */
export type ToolAudience = z.infer<typeof toolAudienceSchema>;

/** Identify an outstanding permission change in this browser. */
export type ToolAudienceReference = z.infer<typeof toolAudienceReferenceSchema>;
