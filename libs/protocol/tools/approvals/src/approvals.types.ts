/** @file Give the card store and the decision handler the types checked by the approval contract. */

import type { z } from 'zod';

import type {
  approvalCardsSchema, approvalDecisionSchema, approvalPageSchema,
} from './approvals.ts';

/** Describe a request and the actions available to the person reading it. */
export type ApprovalCard = z.infer<typeof approvalCardsSchema>[number];

/** Keep a checked set of cards with the token needed to submit a decision. */
export type ApprovalPage = z.infer<typeof approvalPageSchema>;

/** Identify the exact request the member approved, refused or asked to retry. */
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;
