/** @file Derive the submitted and returned values from the checks used by Web and Server. */

import type { z } from 'zod';
import type {
  addonReview,
  addonSubmission,
  addonRequestResultSchema,
  addonRequestsSchema,
  AddonRefusal,
} from './addon-requests.ts';

/** Keep the checked request separate from the member who submitted it. */
export type AddonRequestInput = z.output<typeof addonSubmission.input>;

/** Identify the reviewed tool or supply a short reason to decline the request. */
export type AddonDecisionInput = z.output<typeof addonReview.input>;

/** Show the caller's requests and the tools available for an admin to choose. */
export type AddonRequests = z.output<typeof addonRequestsSchema>;

/** Describe a submitted request and any decision already made. */
export type AddonRequestRow = AddonRequests['rows'][number];

/** Report a status or a refusal without returning internal append details. */
export type AddonRequestResult = z.output<typeof addonRequestResultSchema>;

/** Allow only a recognised explanation for a refusal. */
export type AddonRefusalReason = typeof AddonRefusal[keyof typeof AddonRefusal];
