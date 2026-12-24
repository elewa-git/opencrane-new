/** @file Verify the accepted wire values independently of the named choices in Web. */
import { expect, it } from 'vitest';

import { memoryDetailSchema, memoryScopesSchema } from '../src/reads.ts';

const scopes = ['person', 'group', 'assistant_notes'];
const kinds = ['fact', 'preference'];
const scopeId = 'scope';
const ownerId = 'member';
const unavailable = 'unavailable';

/** Keep all three kinds of Memory available to a reader with permission. */
function checkScope(scopeKind: string)
{
  const audience = { kind: scopeKind, ownerId };
  const scope = { scopeId, scopeKind, ownerId, audience, canRead: true };
  const reply = { scopes: [scope] };
  expect(memoryScopesSchema.parse(reply)).toEqual(reply);
}

/** Preserve readable facts but remove stale links and labels from unavailable sources. */
function checkKind(kind: string)
{
  const fact = {
    memoryId: 'saved', revision: 4, text: 'Follow up in writing', kind, pinned: false,
    expiresAt: null, savedAt: '2026-10-17T00:00:00Z',
  };
  const reference = { conversationId: 'chat', messageId: 'line' };
  const hidden = { status: unavailable, reference, label: 'Old message' };
  const reply = { scopeId, fact, sources: [hidden], canForget: false };
  const expected = { ...reply, sources: [{ status: unavailable }] };
  expect(memoryDetailSchema.parse(reply)).toEqual(expected);
}

it.each(scopes)('accepts the saved scope kind %s', checkScope);
it.each(kinds)('reads a %s without retaining a hidden source', checkKind);
