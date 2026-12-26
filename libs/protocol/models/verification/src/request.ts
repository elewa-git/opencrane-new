/** @file Check a provider command before recording it or issuing a dispatch permit. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';

import { CheckAction } from './command.types.ts';

/** Receive an administrator's signed request to check a connection. */
export const providerVerificationPath = '/providers/verify';

const revision = z.int();
const reviewedConnection = {
  providerId: recordIdSchema,
  commandId: recordIdSchema,
  expectedRevision: revision.positive(),
};

const freeCheck = z.strictObject({
  ...reviewedConnection,
  action: z.enum([CheckAction.Reachability, CheckAction.Skip]),
});

const paidCheck = z.strictObject({
  ...reviewedConnection,
  action: z.literal(CheckAction.Test),
  model: providerModelIdSchema,
  priceTableId: recordIdSchema,
  consent: z.literal(true),
});

/** Require a priced model and consent for a paid check. Refuse extra fields on all actions. */
export const providerVerificationSchema = z.discriminatedUnion('action', [freeCheck, paidCheck]);
