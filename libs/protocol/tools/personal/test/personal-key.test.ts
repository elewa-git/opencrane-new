import { expect, it } from 'vitest';
import {
  pendingPersonalKeySchema, savedPersonalKeySchema, personalKeyChangeSchema,
  personalKeySelectionSchema, savedPersonalOAuthAttemptSchema,
} from '../src/personal-connections.ts';

function keyReceipts() {
  const pending = { kind: 'key', profileId: 'member', changeRef: crypto.randomUUID() };
  expect(pendingPersonalKeySchema.parse(pending)).toEqual(pending);
  const invalid = { ...pending, changeRef: 'not-a-uuid' };
  expect(pendingPersonalKeySchema.safeParse(invalid).success).toBe(false);
  const saved = { status: 'saved_unverified', sequence: 1, changeRef: 'change' };
  expect(savedPersonalKeySchema.parse({ ...saved, extra: true })).toEqual(saved);
  expect(savedPersonalKeySchema.safeParse({ ...saved, sequence: 0 }).success).toBe(false);
  const confirmed = { status: 'confirmed', changeRef: 'change' };
  const selected = { status: 'selected', changeRef: 'change' };
  expect(personalKeyChangeSchema.parse(confirmed)).toEqual(confirmed);
  expect(personalKeySelectionSchema.parse(selected)).toEqual(selected);
  expect(personalKeyChangeSchema.safeParse(selected).success).toBe(false);
  expect(personalKeySelectionSchema.safeParse(confirmed).success).toBe(false);
}

function savedConsent() {
  const profileId = crypto.randomUUID();
  const pending = { profileId };
  expect(savedPersonalOAuthAttemptSchema.parse(pending)).toEqual(pending);
  const chat = { profileId, conversation: 'chat', expiresAt: 1 };
  const review = { profileId, chat, consentUrl: 'https://example.test', scopes: ['email'] };
  expect(savedPersonalOAuthAttemptSchema.parse(review)).toEqual(review);
  const expired = { ...review, chat: { ...chat, expiresAt: 0 } };
  expect(savedPersonalOAuthAttemptSchema.safeParse(expired).success).toBe(false);
  expect(savedPersonalOAuthAttemptSchema.safeParse({ ...review, extra: true }).success).toBe(false);
  expect(savedPersonalOAuthAttemptSchema.safeParse({ profileId: 'member' }).success).toBe(false);
}

it('distinguishes key receipts and validates a saved change reference', keyReceipts);
it('accepts only a saved sign-in reference or the corresponding consent details', savedConsent);
