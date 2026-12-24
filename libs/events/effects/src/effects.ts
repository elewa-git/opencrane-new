/** @file Check a gateway report, an uncertain call or the evidence used to resolve its cost. */
import { z } from 'zod';

import { centsSchema, digestSchema, id } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { modelUsageSchema } from '@opencrane/events-models-usage';

/** Identify the records that explain the cost of a permitted external call. */
export const EffectEventType = {
  /** Record a result the gateway saw when the call completed. */
  Observed: 'effect.observed',
  /** Report that the final charge is still in doubt. */
  Uncertain: 'effect.uncertain',
  /** Save the decision and evidence that settle or release the reservation. */
  Resolved: 'effect.resolved',
} as const;

/** Check the result and whole-cent cost observed by the gateway for a permitted call. */
export const effectObservedDataSchema = z
  .object({
    permitId: z.string().min(1),
    computerId: z.string().min(1),
    // The tool that was called, e.g. "odoo.read" or a model name.
    tool: z.string().min(1),
    // What the call reached: a model, an MCP server, or a web domain.
    destination: z.string().min(1),
    // Integer euro cents, like budget.reserved and budget.settled: this is the
    // event the budget actor turns into budget.settled (settledCents), so it
    // has to be the same whole-cents shape, not a float in euros.
    costCents: centsSchema,
    outcome: z.enum(['success', 'error']),
    usage: modelUsageSchema.optional(),
  })
  .strict();

/** Record why a permitted call could not be settled automatically. */
export const effectUncertainDataSchema = z
  .object({ permitId: id, computerId: id, reason: z.enum(['settle_timeout', 'computer_lost', 'unknown_tariff', 'missing_usage', 'transport_failure']) })
  .strict();

// Evidence contains opaque receipt ids and hashes, never raw provider bodies or credentials.
const evidenceFields = { reference: recordIdSchema, digest: digestSchema };
/** Require evidence and a zero charge whenever someone releases a reservation. */
export const effectResolvedDataSchema = z.object({
  permitId: id, reservationId: id, resolvedBy: id, outcome: z.enum(['settled', 'released']), settledCents: centsSchema,
  evidence: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('provider_receipt'), ...evidenceFields, amountCents: centsSchema }).strict(),
    z.object({ kind: z.literal('dispatch_record'), ...evidenceFields, notDispatched: z.literal(true) }).strict(),
  ])).min(1).max(10),
}).strict().refine(d => d.outcome !== 'released' || d.settledCents === 0, 'Released calls have no cost');
