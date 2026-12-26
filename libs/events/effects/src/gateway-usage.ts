/** @file Limit Gateway reports to a permit and provider evidence before Budget calculates a cost. */

import { z } from 'zod';

import { modelUsageSchema } from '@opencrane/events-models-usage';

import { EffectReason, ObservationOutcome } from './effect-values.ts';

const id = z.uuid();
const counts = modelUsageSchema.omit({ priceTableId: true });
const reasons = z.enum([EffectReason.MissingUsage, EffectReason.TransportFailure]);

/** Keep the original file formats for the three observations the writer can receive. */
export const GatewayUsage = {
  /** Keep a hold open when a request may have run but its cost is still uncertain. */
  Uncertain: z.strictObject({ id, uncertainReason: reasons }),
  /** Carry token counts without accepting a tariff, model or cost from the reporter. */
  Measured: z.strictObject({ id, ...counts.shape }),
  /** Distinguish an explicit provider error from a lost report. */
  Failed: z.strictObject({ id, outcome: z.literal(ObservationOutcome.Error) }),
} as const;

/** Refuse tool observations, local Gateway denials and any unrelated command on this channel. */
export const gatewayUsageReport = z.union([
  GatewayUsage.Uncertain, GatewayUsage.Measured, GatewayUsage.Failed,
]);
