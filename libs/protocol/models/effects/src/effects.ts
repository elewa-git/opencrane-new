/** @file Check the details an administrator may see when reviewing an unsettled model call. */

import { recordIdSchema } from '@opencrane/events/ids';
import { z } from 'zod';
import {
  EffectEvidenceKind, EffectReason, EffectState, ObservationOutcome,
} from '@opencrane/protocol-models-spending/values';

const id = recordIdSchema;
const priceTableId = z.string().min(1);
const cents = z.number().int().nonnegative().safe();
const usageSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cachedInputTokens: z.number().int().nonnegative().optional(),
  cacheWriteTokens: z.number().int().nonnegative().optional(),
  priceTableId,
}).strict();
const evidenceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal(EffectEvidenceKind.ProviderReceipt),
    reference: id, digest: z.string().regex(/^[0-9a-f]{64}$/u),
    amountCents: cents,
  }).strict(),
  z.object({
    kind: z.literal(EffectEvidenceKind.DispatchRecord),
    reference: id, digest: z.string().regex(/^[0-9a-f]{64}$/u),
    notDispatched: z.literal(true),
  }).strict(),
]);

// Only final outcomes can appear on a resolution or its original receipt.
const resolutionOutcome = z.enum([EffectState.Settled, EffectState.Released]);

/** Show the reserved cost, observed usage and any decision about the final charge. */
export const effectStatusSchema = z.object({
  permitId: id,
  reservationId: id,
  reservedAt: z.iso.datetime({ offset: true }),
  reservedCents: cents,
  settledCents: cents.nullable(),
  model: z.string().min(1),
  priceTableId,
  sequence: z.number().int().nonnegative(),
  state: z.enum(Object.values(EffectState)),
  label: z.string(),
  conflict: z.boolean(),
  reasons: z.array(z.enum(Object.values(EffectReason))),
  observations: z.array(z.object({
    eventId: z.string().min(1).max(200),
    outcome: z.enum(Object.values(ObservationOutcome)),
    costCents: cents,
    usage: usageSchema.optional(),
  }).strict()),
  resolution: z.object({
    outcome: resolutionOutcome,
    settledCents: cents,
    evidence: z.array(evidenceSchema),
  }).strict().nullable(),
}).strict();

/** Read the list of calls waiting for usage or an administrative decision. */
export const effectListResponseSchema = z.object({
  effects: z.array(effectStatusSchema),
}).strict();

/** Check one call and the original receipt if the server sent it. */
export const effectDetailResponseSchema = effectStatusSchema.extend({
  csrf: z.string().min(1),
  resolutionReceipt: z.object({
    changeRef: id,
    eventId: id,
    position: z.int().positive(),
    time: z.iso.datetime(),
    resolvedBy: id,
    outcome: resolutionOutcome,
    settledCents: cents,
  }).strict().nullable().optional(),
}).strict();

/** Describe a call in the spending list without the details needed to submit a decision. */
export type EffectStatus = z.infer<typeof effectStatusSchema>;
/** Keep the checked call details and the token needed to send a decision together. */
export type EffectDetail = z.infer<typeof effectDetailResponseSchema>;

/** Distinguish held evidence from other conflicts that require a fresh read. */
export const resolutionConflictSchema = z.object({ status: z.string() });
