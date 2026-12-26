/** @file Validate model lists and paid test replies before interpreting a provider response. */
import { z } from 'zod';

const text = z.string();
const integer = z.int();
const tokens = integer.nonnegative();

const providerContentSchema = z.object({
  type: text,
  text: text.optional(),
});
const messageParts = z.array(providerContentSchema);
const providerOutputSchema = z.object({
  type: text,
  content: messageParts.optional(),
});
const providerTokenDetailsSchema = z.object({
  cached_tokens: tokens.optional(),
  cache_write_tokens: tokens.optional(),
});
const providerUsageSchema = z.object({
  input_tokens: tokens,
  output_tokens: tokens,
  input_tokens_details: providerTokenDetailsSchema.optional(),
});
/** Check the answer and the token counts needed for settlement. */
export const providerResponseSchema = z.object({
  status: text,
  output: z.array(providerOutputSchema),
  usage: providerUsageSchema,
});
const model = z.object({ id: text.min(1) });

/** Require a list of model identifiers before confirming the provider is reachable. */
export const providerModelListSchema = z.object({
  data: z.array(model),
});

/** Identify a denied or invalid verification command on the private connection. */
export const VerificationStatus = {
  /** Do not release credentials or treat a refusal as a recorded verification. */
  Refused: 'refused',
} as const;
