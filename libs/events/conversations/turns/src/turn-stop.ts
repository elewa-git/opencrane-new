/** @file Distinguish a member asking to stop a turn from a request to stop for budget reasons. */
import { z } from 'zod';

const id = z.string().min(1);

/** Require the requester or a budget stop reference before recording a stop request. */
export const agentTurnStopRequestedDataSchema = z.union([
  z.object({ conversationId: id, turnId: id, requestedBy: id }).strict(),
  z.object({ conversationId: id, turnId: id, reason: z.literal('budget'), stopId: id }).strict(),
]);
