/** @file Identify the cause of a refused model choice or provider check. */
import { z } from 'zod';

/** Explain why the requested model could not be selected. */
const ChoiceRefusal = {
  /** The caller cannot choose this model. */
  PermissionDenied: 'permission_denied',
  /** The provider connection cannot serve this request yet. */
  ConnectionNotReady: 'connection_not_ready',
  /** An administrator has yet to enable this model. */
  ModelNotEnabled: 'model_not_enabled',
} as const;

/** Check the reasons a requested model choice can be refused. */
export const providerChoiceRefusalSchema = z.enum(Object.values(ChoiceRefusal));

/** A priced test can also be refused before it starts when the price is missing. */
export const providerForbiddenReason = {
  ...providerChoiceRefusalSchema.enum,
  /** Keep a missing price separate from a permission refusal. */
  UnknownPrice: 'unknown_price',
} as const;

/** HTTP 403 can include extra details. Read only the reason needed for recovery. */
export const providerForbiddenSchema = z.object({ reason: z.enum(providerForbiddenReason) });
