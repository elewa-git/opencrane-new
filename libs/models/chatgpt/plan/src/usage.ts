/**
 * @file Show a member how much of their ChatGPT plan is left.
 *
 * Provider replies hold more than members should see. Only the current limits and resets leave this
 * file, and only when they belong to the same account.
 */
import { chatGptUsageSchema, currentChatGptUsage } from '@opencrane/protocol-models-chatgpt';
import { z } from 'zod';
import { reportFailure } from './diagnostics.ts';

/** Name the exact account whose usage may be shown. */
export interface UsageAccount {
/** Name the member's installation. */
  silo: string;
/** Name the member who linked the account. */
  memberId: string;
/** Identify the linked OpenAI account. */
  subject: string;
/** Identify the sign-in when the reading must belong to that same sign-in. */
  consentId?: string;
}

/** Read an existing account snapshot inside models. This cannot renew or spend a grant. */
export type UsageReader = (account: UsageAccount) => UsageAccount & {
/** Show when the provider was last asked. */
  checkedAt: number;
/** Hold the provider's own reply, which is checked before anything is shown. */
  limits: unknown;
} | undefined;

const bucket = z.object({
  limitId: z.literal('codex').nullish(),
  primary: z.unknown().optional(),
  secondary: z.unknown().optional(),
});
const credit = z.object({
  status: z.literal('available'),
  resetType: z.literal('codexRateLimits'),
  expiresAt: z.number().nullish(),
});
const summary = z.object({
  availableCount: z.int().nonnegative(),
  credits: z.array(credit).nullish(),
});
const limits = z.object({
  rateLimits: z.unknown().optional(),
  rateLimitsByLimitId: z.object({ codex: z.unknown().optional() }).nullish(),
  rateLimitResetCredits: z.unknown().optional(),
});

/** Prefer the named Codex bucket. Other products may have independent windows. */
function windowsFor(raw: unknown) {
  const parsed = bucket.safeParse(raw);
  if (!parsed.success) return [];
  const windows = [];
  for (const value of [parsed.data.primary, parsed.data.secondary]) {
    const window = chatGptUsageSchema.shape.windows.element.safeParse(value);
    if (window.success) windows.push(window.data);
  }
  return windows;
}

/** A provider may cap the list of credits. Only its count tells us how many are available. */
function manualResetsFor(raw: unknown) {
  const parsed = summary.safeParse(raw);
  if (!parsed.success) return;
  const expiresAt: number[] = [];
  for (const row of parsed.data.credits ?? []) {
    if (row.expiresAt != null) expiresAt.push(row.expiresAt);
  }
  const count = { availableCount: parsed.data.availableCount, expiresAt };
  return chatGptUsageSchema.shape.manualResets.safeParse(count).data;
}

/** Never share another member's reading, arbitrary credit metadata or an account identifier. */
export function accountUsage(account: UsageAccount, read: UsageReader) {
  let snapshot;
  try {
    snapshot = read(account);
  } catch (error) {
    reportFailure('usage', error);
    return;
  }
  if (snapshot?.silo !== account.silo || snapshot.memberId !== account.memberId ||
    snapshot.subject !== account.subject) return;
  if (account.consentId !== undefined && snapshot.consentId !== account.consentId) return;
  const result = limits.safeParse(snapshot.limits);
  if (!result.success) return;
  const data = result.data;
  const raw = data.rateLimitsByLimitId ? data.rateLimitsByLimitId.codex : data.rateLimits;
  const usage = chatGptUsageSchema.safeParse({
    checkedAt: snapshot.checkedAt,
    windows: windowsFor(raw),
    manualResets: manualResetsFor(data.rateLimitResetCredits),
  });
  return currentChatGptUsage(usage.data, Math.floor(Date.now() / 1000));
}
