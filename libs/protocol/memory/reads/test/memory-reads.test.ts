/** @file Pin the read contract with independent examples of readable and hidden facts. */
import { expect, it } from 'vitest';
import {
  memoryDetailSchema,
  memoryPageSchema,
  memoryPermissionsApplyingSchema,
  memoryScopesSchema,
} from '../src/reads.ts';

const scopeId = 'personal';
const memoryId = 'fact';
const revision = 2;
const fact = {
  memoryId, revision, text: 'Use the short name', kind: 'preference',
  savedAt: '2026-10-17T00:00:00Z', pinned: false, expiresAt: null,
};

/** Never coerce an array or object into a recognised scope kind. */
function _checkScopes()
{
  const audience = { kind: 'person', ownerId: 'member' };
  const scope = { scopeId, scopeKind: 'person', ownerId: 'member', audience, canRead: true };
  const reply = { scopes: [scope] };
  const invalid = { ...scope, scopeKind: ['person'] };
  const malformed = { scopes: [invalid] };
  expect(memoryScopesSchema.parse(reply)).toEqual(reply);
  expect(memoryScopesSchema.safeParse(malformed).success).toBe(false);
}

/** The list needs its scope even when Server omits text to fit the page limit. */
function _checkPage()
{
  const limited = { memoryId: 'next', revision, reason: 'page_limit' };
  const page = { scopeId, facts: [fact, limited], returnedCount: 2, nextCursor: null };
  const unscoped = { ...page, scopeId: undefined };
  const incomplete = { ...page, returnedCount: 3 };
  expect(memoryPageSchema.parse(page)).toEqual(page);
  expect(memoryPageSchema.safeParse(unscoped).success).toBe(false);
  expect(memoryPageSchema.safeParse(incomplete).success).toBe(false);
}

/** Discard a refused reference even if a reply includes it by mistake. */
function _checkSources()
{
  const reference = { conversationId: 'chat', messageId: 'message' };
  const available = { status: 'available', reference };
  const refused = { status: 'refused', reference };
  const labelled = { status: 'available', label: "a member's statement" };
  const sources = [available, labelled, refused];
  const reply = { scopeId, fact, sources, canForget: true };
  const publicSources = [available, labelled, { status: 'refused' }];
  const expected = { ...reply, sources: publicSources };
  const invalid = { status: 'available', reference: { conversationId: 'chat' } };
  const malformed = { ...reply, sources: [invalid] };
  expect(memoryDetailSchema.parse(reply)).toEqual(expected);
  expect(memoryDetailSchema.safeParse(malformed).success).toBe(false);
}

/** Keep removed content out of the result even if old fields travel with the notice. */
function _checkRemoval()
{
  const removed = { status: 'unavailable', scopeId, memoryId, revision, reason: 'forgotten' };
  const stale = { ...removed, fact, canForget: true, sources: [] };
  const missingReason = { ...removed, reason: undefined };
  expect(memoryDetailSchema.parse(stale)).toEqual(removed);
  expect(memoryDetailSchema.safeParse(missingReason).success).toBe(false);
}

/** A generic service outage must never trigger the permission retry loop. */
function _checkTemporaryDelay()
{
  const applying = { status: 'unavailable', reason: 'permissions_applying' };
  const outage = { status: 'unavailable', reason: 'memory_unavailable' };
  expect(memoryPermissionsApplyingSchema.parse(applying)).toEqual(applying);
  expect(memoryPermissionsApplyingSchema.safeParse(outage).success).toBe(false);
}

it('requires a recognised kind and audience for each scope', _checkScopes);
it('checks a page and its limited rows together', _checkPage);
it('checks available references and strips refused ones', _checkSources);
it('requires a reason and removes all fact text from a removal notice', _checkRemoval);
it('recognises only a temporary permissions delay', _checkTemporaryDelay);
