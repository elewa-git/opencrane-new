/** @file Check a gateway report, an uncertain call or the evidence used to resolve its cost. */
import { z } from 'zod';

import { centsSchema, digestSchema, id } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { modelUsageSchema } from '@opencrane/events-models-usage';

import {
  EffectEvidenceKind,
  EffectReason,
  EffectResolution,
  ObservationOutcome,
} from './effect-values.ts';

/** Identify the records that explain the cost of a permitted external call. */
export const EffectEventType = {
  /** Record a result the gateway saw when the call completed. */
  Observed: 'effect.observed',
  /** Report that the final charge is still in doubt. */
  Uncertain: 'effect.uncertain',
  /** Save the decision and evidence that settle or release the reservation. */
  Resolved: 'effect.resolved',
} as const;

const attemptResults = Object.values(ObservationOutcome);
const uncertaintyReasons = Object.values(EffectReason);
const resolutionOutcomes = Object.values(EffectResolution);
const text = z.string();
const nonEmpty = text.min(1);

/** Check the result and whole-cent cost observed by the gateway for a permitted call. */
export const effectObservedDataSchema = z.strictObject({
  permitId: nonEmpty,
  computerId: nonEmpty,
  tool: nonEmpty,
  destination: nonEmpty,
  costCents: centsSchema,
  outcome: z.enum(attemptResults),
  usage: modelUsageSchema.optional(),
});

/** Record why a permitted call could not be settled automatically. */
export const effectUncertainDataSchema = z.strictObject({
  permitId: id,
  computerId: id,
  reason: z.enum(uncertaintyReasons),
});

// Accept receipt references and hashes only. The provider response may contain credentials.
const evidenceFields = { reference: recordIdSchema, digest: digestSchema };
const receipt = z.strictObject({
  kind: z.literal(EffectEvidenceKind.ProviderReceipt),
  ...evidenceFields,
  amountCents: centsSchema,
});
const dispatchRecord = z.strictObject({
  kind: z.literal(EffectEvidenceKind.DispatchRecord),
  ...evidenceFields,
  notDispatched: z.literal(true),
});
const evidence = z.discriminatedUnion('kind', [receipt, dispatchRecord]);
const maximumEvidenceRecords = 10;
const records = z.array(evidence);
const requiredEvidence = records.min(1);
const resolution = z.strictObject({
  permitId: id,
  reservationId: id,
  resolvedBy: id,
  outcome: z.enum(resolutionOutcomes),
  settledCents: centsSchema,
  evidence: requiredEvidence.max(maximumEvidenceRecords),
});

/** Reject a charge when the evidence shows the call never went out. */
function allowsCharge(data: z.infer<typeof resolution>): boolean
{
  return data.outcome !== EffectResolution.Released || data.settledCents === 0;
}

/** Require evidence and a zero charge whenever someone releases a reservation. */
export const effectResolvedDataSchema = resolution.refine(
  allowsCharge,
  'Released calls have no cost',
);
