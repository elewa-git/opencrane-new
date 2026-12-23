import { z } from 'zod';

export const sessionStatusSchema = z.object({ authenticated: z.boolean() });

export const sessionIdentitySchema = z.object({
  authenticated: z.boolean(),
  user: z.object({ name: z.string().optional() }).nullable(),
});

export const siloClaimReplySchema = z.object({
  status: z.enum(['claimed', 'refused', 'unavailable']),
  reason: z.string().optional(),
});
