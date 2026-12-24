/** @file Describe the outcomes Server accepts when an administrator reviews a request. */

import { addonDecisionInputSchema } from '@opencrane/protocol/addon-requests';

const [added, declined] = addonDecisionInputSchema.options;

/** Keep each control tied to the decision it submits for the selected request. */
export const AddonOutcome = {
  /** Link an existing reviewed integration to the request. */
  Added: added.shape.outcome.value,
  /** Record why the organisation cannot supply the requested app. */
  Declined: declined.shape.outcome.value,
} as const;

/** Allow only a choice supported by the decision form. */
export type AddonOutcome = typeof AddonOutcome[keyof typeof AddonOutcome];
