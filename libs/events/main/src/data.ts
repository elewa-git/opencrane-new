/** @file Check event data for the registry before an append or during replay. */
import { centsSchema, digestSchema, id, reasonCodeSchema } from '@opencrane/events-fields';
// Check the fields that projections and reactions read from these events.
// See docs/architecture/events.md for the identifiers and actors each one needs.
//
// Two security rules from events.md rule 5 are schema rules here, not prose:
// - conversation prose has bounded named fields; memory and personal answers stay encrypted;
// - tool arguments and commands travel only as a sha-256 digest, and
//   credentials only as a `secretRef`, never a token or password value.
import { z } from 'zod';

// --- Company brain -------------------------------------------------------

/** Name the memories merged into one entry. The event is reserved and nothing saves it yet. */
export const memoryConsolidatedDataSchema = z
  .object({ scopeId: id, consolidationId: id, memoryIds: z.array(id).min(1) })
  .strict();

/** Record a request to share a memory scope with a wider one. Nothing saves this event yet. */
export const scopePromotionRequestedDataSchema = z
  .object({ scopeId: id, targetScopeId: id, requestedBy: id })
  .strict();

/** Record who approved sharing a memory scope. Nothing saves this event yet. */
export const scopePromotedDataSchema = z
  .object({ scopeId: id, targetScopeId: id, approvedBy: id })
  .strict();

// --- Routines and delegation ----------------------------------------------


// --- Security --------------------------------------------------------------

/** Report unmatched or excess model spending. Older events also record refused calls. */
export const securityAlertRaisedDataSchema = z
  .object({
    alertId: id,
    severity: z.enum(['low', 'medium', 'high', 'critical']),
    reason: reasonCodeSchema,
    overrun: z.object({ model: id, reservedCents: centsSchema, settledCents: centsSchema }).strict().optional(),
    decision: z.object({ outcome: z.literal('deny'), requesterId: id.optional(), assistantId: id.optional(),
      contextDigest: digestSchema }).strict().optional(),
  })
  .strict();
