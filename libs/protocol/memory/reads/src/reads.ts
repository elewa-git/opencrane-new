/** @file Check saved Memory replies before the browser shows facts or links to their sources. */
import { z } from 'zod';

import { MemoryFactKind, MemoryReadReason, MemoryReadStatus, MemoryScopeKind } from './read-values.ts';

const identifier = z.string().min(1);
const audience = z.object({ kind: identifier, ownerId: identifier });
const scope = z.object({
  scopeId: identifier,
  scopeKind: z.enum(MemoryScopeKind),
  ownerId: identifier,
  audience,
  canRead: z.boolean(),
});

/** Web offers only the scopes that Server says this member may read. */
export const memoryScopesSchema = z.object({ scopes: z.array(scope) });

const identity = z.object({ memoryId: identifier, revision: z.int().positive() });
const fact = identity.extend({
  text: z.string(),
  kind: z.enum(MemoryFactKind),
  pinned: z.boolean(),
  expiresAt: z.string().nullable(),
  savedAt: z.string(),
});

// A limited row names the fact without carrying its private text.
const limited = identity.extend({ reason: z.literal(MemoryReadReason.PageLimit) });
const row = z.union([limited, fact]);
const page = z.object({
  scopeId: identifier,
  facts: z.array(row),
  returnedCount: z.int().nonnegative(),
  nextCursor: z.string().nullable(),
});

/** A partial page cannot safely determine which results the cursor follows. */
function _matchesCount(reply: z.infer<typeof page>): boolean
{
  return reply.returnedCount === reply.facts.length;
}

/** Reject incomplete pages before the caller uses their next cursor. */
export const memoryPageSchema = page.refine(_matchesCount);

const reference = z.object({ conversationId: identifier, messageId: identifier });
const available = z.object({
  status: z.literal(MemoryReadStatus.Available),
  label: z.string().optional(),
  reference: reference.optional(),
});

// Strip any old label or reference when the source is no longer readable.
const hidden = z.object({
  status: z.enum([MemoryReadStatus.Refused, MemoryReadStatus.Unavailable]),
});
const source = z.discriminatedUnion('status', [available, hidden]);

const visible = z.object({
  status: z.undefined().optional(),
  scopeId: identifier,
  fact,
  sources: z.array(source),
  canForget: z.boolean(),
  canCorrect: z.boolean().optional(),
});

const removed = z.object({
  status: z.literal(MemoryReadStatus.Unavailable),
  scopeId: identifier.optional(),
  memoryId: identifier.optional(),
  revision: z.int().positive().nullable().optional(),
  reason: z.string().min(1),
});

/** A malformed removal notice must never fall back to showing the old fact. */
export const memoryDetailSchema = z.union([removed, visible]);

/** Only this temporary delay permits a read to repeat while permissions catch up. */
export const memoryPermissionsApplyingSchema = z.object({
  status: z.literal(MemoryReadStatus.Unavailable),
  reason: z.literal(MemoryReadReason.PermissionsApplying),
});
