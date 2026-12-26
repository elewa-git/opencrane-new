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

/** Confirm that the writer handled this permit without returning prices or spending details. */
export const gatewayUsageReceipt = z.strictObject({ id });

/** Accept only the three calls a validated provider report can describe. */
interface ProviderReceiver
{
  /** Supply counts for a measured call or the provider's explicit error. */
  effect(
    permit: string, usage?: z.infer<typeof counts>, outcome?: typeof ObservationOutcome.Error,
  ): Promise<void>;
  /** Keep uncertainty separate from a confirmed provider error. */
  uncertain(permit: string, reason: z.infer<typeof reasons>): Promise<void>;
}

/** Pass a checked report to its matching callback without deciding its cost or validity. */
export function deliverGatewayUsage(
  receiver: ProviderReceiver, report: z.infer<typeof gatewayUsageReport>,
)
{
  if ('uncertainReason' in report)
    return receiver.uncertain(report.id, report.uncertainReason);
  if ('outcome' in report)
    return receiver.effect(report.id, undefined, report.outcome);
  const { id, ...usage } = report;
  return receiver.effect(id, usage);
}
