/** @file Check account commands and hide stale ChatGPT usage from the member. */
import { z } from 'zod';

const destination = z.enum(['account', 'spending']);
const context = {
  sessionDigest: z.string().regex(/^[a-f0-9]{64}$/),
  origin: z.url().max(512),
};

/** Match each status, sign-in or disconnect request to its browser session and site. */
export const chatGptCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...context, action: z.literal('status') }),
  z.strictObject({ ...context, action: z.literal('start'), returnTo: destination }),
  z.strictObject({ ...context, action: z.literal('disconnect') }),
  z.strictObject({ ...context, action: z.literal('callback'), state: z.string().min(1).max(512),
    code: z.string().min(1).max(4096).optional(), denied: z.boolean().optional() }),
]);
/** Describe a checked command for a member’s personal ChatGPT account. */
export type ChatGptCommand = z.infer<typeof chatGptCommandSchema>;

// Codex reports seconds. Exclude millisecond timestamps before converting for display.
const unixSeconds = z.int().positive().max(253_402_300_799);
const windowSchema = z.strictObject({
  usedPercent: z.number().min(0).max(100),
  windowDurationMins: z.int().positive(),
  resetsAt: unixSeconds,
});

/** The provider may omit reset details or send fewer dates than the available count. */
function possibleDates(value: { availableCount: number; expiresAt: number[] }) {
  return value.expiresAt.length <= value.availableCount;
}

const manualResets = z.strictObject({
  availableCount: z.int().nonnegative(),
  expiresAt: z.array(unixSeconds),
}).refine(possibleDates);

/** Check Unix timestamps, usage windows and optional counts of available resets. */
export const chatGptUsageSchema = z.strictObject({
  checkedAt: unixSeconds,
  windows: z.array(windowSchema).max(2),
  manualResets: manualResets.optional(),
});
/** Describe the usage last reported for the connected account. */
export type ChatGptUsage = z.infer<typeof chatGptUsageSchema>;
/** Hide a usage reading once it reaches this age in seconds. */
export const CHATGPT_USAGE_MAX_AGE_SECONDS = 300;

/** Retire each window independently. An expired credit invalidates the last known count. */
export function currentChatGptUsage(usage: ChatGptUsage | undefined,
  nowSeconds: number): ChatGptUsage | undefined {
  if (!usage || !Number.isFinite(nowSeconds)) return;
  const age = nowSeconds - usage.checkedAt;
  if (age < 0 || age >= CHATGPT_USAGE_MAX_AGE_SECONDS) return;
  const result: ChatGptUsage = { checkedAt: usage.checkedAt, windows: [] };
  for (const window of usage.windows) {
    if (window.resetsAt > nowSeconds) result.windows.push(window);
  }
  const resets = usage.manualResets;
  if (resets && !resets.expiresAt.some(expired)) result.manualResets = resets;
  if (result.windows.length || result.manualResets) return result;
  return undefined;

  /** Never infer the new count from a possibly incomplete list. */
  function expired(timestamp: number) {
    return timestamp <= nowSeconds;
  }
}

/** Accept only the email address the member may see when checking a linked account. */
export const chatGptAccountSchema = z.strictObject({ email: z.email().max(320).optional() });
const statusFields = { ...chatGptAccountSchema.shape, returnTo: destination.optional() };
/** Accept usage only for a connected account and limit redirects to OpenAI sign-in. */
export const chatGptResultSchema = z.union([
  z.strictObject({ status: z.literal('connected'), ...statusFields, usage: chatGptUsageSchema.optional() }),
  z.strictObject({ status: z.enum(['unavailable', 'ready', 'cancelled', 'failed',
    'needs_consent', 'expired']), ...statusFields }),
  z.strictObject({ status: z.literal('redirect'), url: z.url().max(8192).refine(value => {
    const url = URL.parse(value);
    return url?.origin === 'https://auth.openai.com' && !url.username && !url.password &&
      !url.hash && url.pathname === '/api/accounts/authorize';
  }) }),
]);
/** Describe the account status or sign-in redirect returned to the browser. */
export type ChatGptResult = z.infer<typeof chatGptResultSchema>;
