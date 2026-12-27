import { expect, it } from 'vitest';
import { chatGptResultSchema, currentChatGptUsage } from '../src/chatgpt.ts';

const now = 1_800_000_000;
const short = { usedPercent: 27, windowDurationMins: 300, resetsAt: now + 120 };
const week = { usedPercent: 0, windowDurationMins: 10080, resetsAt: now + 7200 };
const manualResets = { availableCount: 3, expiresAt: [now + 240] };
const usage = { checkedAt: now, windows: [short, week], manualResets };

it('exposes two windows and an independent count with partial expiry information only when linked', () => {
  const linked = { status: 'connected', usage };
  expect(chatGptResultSchema.parse(linked)).toEqual(linked);
  expect(chatGptResultSchema.safeParse({ status: 'expired', usage }).success).toBe(false);
  expect(currentChatGptUsage(usage, now)).toEqual(usage);
});

it('keeps an unknown count distinct from a verified zero even without a usage window', () => {
  const unavailable = { windows: [], checkedAt: now };
  expect(currentChatGptUsage(unavailable, now)).toBeUndefined();
  const empty = { ...unavailable, manualResets: { availableCount: 0, expiresAt: [] } };
  expect(currentChatGptUsage(empty, now)).toEqual(empty);
  expect(currentChatGptUsage({ ...unavailable, windows: [short] }, now)).not.toHaveProperty('manualResets');
});

it('retires expired windows independently without guessing how much a reset restored', () => {
  expect(currentChatGptUsage(usage, short.resetsAt)).toEqual({ ...usage, windows: [week] });
  const afterExpiry = currentChatGptUsage(usage, now + 240);
  expect(afterExpiry).toEqual({ checkedAt: now, windows: [week] });
  expect(currentChatGptUsage(usage, now + 300)).toBeUndefined();
  expect(currentChatGptUsage(usage, now - 1)).toBeUndefined();
  expect(currentChatGptUsage(undefined, now)).toBeUndefined();
});

it('refuses invalid percentages, counts, durations, timestamp units and unfiltered provider data', () => {
  for (const extra of [
    { windows: [{ ...short, usedPercent: 101 }] },
    { windows: [{ ...short, usedPercent: -1 }] },
    { windows: [{ ...short, windowDurationMins: 0 }] },
    { windows: [{ ...short, resetsAt: now * 1000 }] },
    { windows: [short, short, week] },
    { manualResets: { availableCount: -1, expiresAt: [] } },
    { manualResets: { availableCount: 1.5, expiresAt: [] } },
    { manualResets: { availableCount: 0, expiresAt: [now + 10] } },
    { manualResets: { ...manualResets, id: 'private' } },
    { accountId: 'private' },
  ]) {
    const result = { status: 'connected', usage: { ...usage, ...extra } };
    expect(chatGptResultSchema.safeParse(result).success).toBe(false);
  }
});
