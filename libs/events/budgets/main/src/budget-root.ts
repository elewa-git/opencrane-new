/** @file Check the allowance and stop records shared by calls within one turn. */
import { z } from 'zod';

const id = z.string().min(1);
/** Bind the spending allowance for a turn to the requester, assistant and paying group. */
export const budgetRootAllowanceSetDataSchema = z.object({
  rootId: id, requesterId: id, conversationId: id, turnId: id, threadId: id,
  assistantId: id, computerId: id, generation: z.int().nonnegative(), payingGroupId: id,
  allowanceCents: z.int().min(1).max(1000),
  preparationDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  maintenance: z.object({
    scopeId: id, nightId: id, batchKey: id, inputRevision: id,
    task: z.literal('frequent_automation'), model: id, providerId: id,
    bindingSequence: z.int().positive(), priceTableId: id,
  }).strict().optional(),
}).strict();
const sourceStopSchema = z.object({
  rootId: id, reason: z.enum(['requester_stop', 'turn_ended', 'access_revoked', 'routine_stop']),
  sourceSubject: id, sourcePosition: z.int().positive(), sourceEventId: id,
}).strict();
/** Require evidence of why the writer stopped accepting reservations for this root. */
export const budgetRootStoppedDataSchema = z.discriminatedUnion('reason', [
  sourceStopSchema,
  z.object({ rootId: id, reason: z.literal('allowance_exhausted'),
    attemptedBoundCents: z.int().positive(), availableCents: z.int().nonnegative() }).strict(),
  z.object({ rootId: id, reason: z.literal('ceiling_stop'), stopId: id }).strict(),
  z.object({ rootId: id, reason: z.literal('budget_reservation_exceeded'),
    reservationId: id }).strict(),
]);

// Keep older holds readable; only new rooted model calls carry retry hashes.
/** Check the evidence that associates a retry with the original dispatch and expiry. */
export const budgetCallRetrySchema = z.object({
  dispatchGate: z.literal(1).optional(),
  // Keep the original native access expiry in Unix milliseconds through writer restarts.
  accessExpiresAt: z.int().nonnegative().optional(),
  retryDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  bodyDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
});
