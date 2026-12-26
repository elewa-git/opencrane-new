/** @file Check the details owners and administrators may see when reviewing a model call. */

import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { centsSchema, digestSchema } from '@opencrane/events-fields';
import {
  EffectEvidenceKind,
  EffectReason,
  ObservationOutcome,
} from '@opencrane/events-effects/values';
import { EffectState } from '@opencrane/protocol-models-spending/values';

const maximumEventIdLength = 200;
const text = z.string();
const nonEmpty = text.min(1);
const integer = z.int();
const count = integer.nonnegative();
const reason = z.enum(Object.values(EffectReason));

const usage = z.strictObject({
  inputTokens: count,
  outputTokens: count,
  cachedInputTokens: count.optional(),
  cacheWriteTokens: count.optional(),
  priceTableId: nonEmpty,
});

const observation = z.strictObject({
  eventId: nonEmpty.max(maximumEventIdLength),
  outcome: z.enum(Object.values(ObservationOutcome)),
  costCents: centsSchema,
  usage: usage.optional(),
});

const providerReceipt = z.strictObject({
  kind: z.literal(EffectEvidenceKind.ProviderReceipt),
  reference: recordIdSchema,
  digest: digestSchema,
  amountCents: centsSchema,
});

const dispatchRecord = z.strictObject({
  kind: z.literal(EffectEvidenceKind.DispatchRecord),
  reference: recordIdSchema,
  digest: digestSchema,
  notDispatched: z.literal(true),
});

const evidence = z.discriminatedUnion('kind', [providerReceipt, dispatchRecord]);

/** Accept only a final outcome in a decision or its original receipt. */
const resolutionOutcome = z.enum([EffectState.Settled, EffectState.Released]);

const resolution = z.strictObject({
  outcome: resolutionOutcome,
  settledCents: centsSchema,
  evidence: z.array(evidence),
});

/** Show the reserved cost, observed usage and any decision about the final charge. */
export const effectStatusSchema = z.strictObject({
  permitId: recordIdSchema,
  reservationId: recordIdSchema,
  reservedAt: z.iso.datetime({ offset: true }),
  reservedCents: centsSchema,
  settledCents: centsSchema.nullable(),
  model: nonEmpty,
  priceTableId: nonEmpty,
  sequence: count,
  state: z.enum(Object.values(EffectState)),
  label: text,
  conflict: z.boolean(),
  reasons: z.array(reason),
  observations: z.array(observation),
  resolution: resolution.nullable(),
});

/** Return both unsettled and reviewed calls on the Spending page. */
export const effectListResponseSchema = z.strictObject({
  effects: z.array(effectStatusSchema),
});

/** Identify the recorded decision even if the final budget charge changes later. */
const receipt = z.strictObject({
  changeRef: recordIdSchema,
  eventId: recordIdSchema,
  position: integer.positive(),
  time: z.iso.datetime(),
  resolvedBy: recordIdSchema,
  outcome: resolutionOutcome,
  settledCents: centsSchema,
});

/** Check one call and the original receipt if the server sent it. */
export const effectDetailResponseSchema = effectStatusSchema.extend({
  csrf: nonEmpty,
  resolutionReceipt: receipt.nullish(),
});

/** Distinguish insufficient evidence from other conflicts that require a fresh read. */
export const resolutionConflictSchema = z.object({ status: text });
