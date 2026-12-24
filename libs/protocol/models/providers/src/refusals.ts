/** @file Identify the cause of a refused model choice or provider check. */
import { z } from 'zod';

/** Check the reasons a requested model choice can be refused. */
export const providerChoiceRefusalSchema = z.enum([
  'permission_denied', 'connection_not_ready', 'model_not_enabled',
]);
/** Describe the refusal shown when an administrator cannot select a model. */
export type ProviderChoiceRefusal = z.infer<typeof providerChoiceRefusalSchema>;

/** A priced test can also be refused before it starts when the price is missing. */
export const providerForbiddenReason = {
  ...providerChoiceRefusalSchema.enum,
  /** Keep a missing price separate from a permission refusal. */
  UnknownPrice: 'unknown_price',
} as const;

/** HTTP 403 can include extra details. Read only the reason needed for recovery. */
export const providerForbiddenSchema = z.object({ reason: z.enum(providerForbiddenReason) });
