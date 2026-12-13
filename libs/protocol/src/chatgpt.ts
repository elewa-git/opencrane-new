import { z } from 'zod';

const destination = z.enum(['account', 'spending']);
const context = {
  sessionDigest: z.string().regex(/^[a-f0-9]{64}$/),
  origin: z.url().max(512),
};

export const chatGptCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...context, action: z.literal('status') }),
  z.strictObject({ ...context, action: z.literal('start'), returnTo: destination }),
  z.strictObject({ ...context, action: z.literal('disconnect') }),
  z.strictObject({ ...context, action: z.literal('callback'), state: z.string().min(1).max(512),
    code: z.string().min(1).max(4096).optional(), denied: z.boolean().optional() }),
]);
export type ChatGptCommand = z.infer<typeof chatGptCommandSchema>;

export const chatGptResultSchema = z.union([
  z.strictObject({ status: z.enum(['unavailable', 'ready', 'cancelled', 'failed',
    'needs_consent', 'expired', 'connected']), email: z.email().max(320).optional(),
    returnTo: destination.optional() }),
  z.strictObject({ status: z.literal('redirect'), url: z.url().max(8192).refine(value => {
    const url = URL.parse(value);
    return url?.origin === 'https://auth.openai.com' && !url.username && !url.password &&
      !url.hash && url.pathname === '/api/accounts/authorize';
  }) }),
]);
export type ChatGptResult = z.infer<typeof chatGptResultSchema>;
