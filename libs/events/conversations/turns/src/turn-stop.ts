/** @file Distinguish a member asking to stop a turn from a request to stop for budget reasons. */
import { z } from 'zod';
import { id } from '@opencrane/events-fields';
import { turnIdentityFields } from './fields.ts';

const memberRequest = z.strictObject({ ...turnIdentityFields, requestedBy: id });

/** Identify a stop that comes from spending controls instead of a member. */
export const TurnStopReason = {
  /** Stop work for the budget request identified by the saved stop id. */
  Budget: 'budget',
} as const;

const budgetRequest = z.strictObject({
  ...turnIdentityFields,
  reason: z.literal(TurnStopReason.Budget),
  stopId: id,
});

/** Require the requester or a budget stop reference before recording a stop request. */
export const agentTurnStopRequestedDataSchema = z.union([memberRequest, budgetRequest]);
