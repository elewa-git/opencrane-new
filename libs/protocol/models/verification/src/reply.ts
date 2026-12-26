/** @file Validate model lists and paid test replies before interpreting a provider response. */
import { z } from 'zod';

const providerContentSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
});
const providerOutputSchema = z.object({
  type: z.string(),
  content: z.array(providerContentSchema).optional(),
});
const providerTokenDetailsSchema = z.object({
  cached_tokens: z.int().nonnegative().optional(),
  cache_write_tokens: z.int().nonnegative().optional(),
});
const providerUsageSchema = z.object({
  input_tokens: z.int().nonnegative(),
  output_tokens: z.int().nonnegative(),
  input_tokens_details: providerTokenDetailsSchema.optional(),
});
/** Check the answer and the token counts needed for settlement. */
export const providerResponseSchema = z.object({
  status: z.string(),
  output: z.array(providerOutputSchema),
  usage: providerUsageSchema,
});
/** Require a list of model identifiers before confirming the provider is reachable. */
export const providerModelListSchema = z.object({
  data: z.array(z.object({ id: z.string().min(1) })),
});
