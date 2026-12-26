/** @file Check saved Memory replies before the browser shows facts or links to their sources. */
import { z } from 'zod';

import { MemoryFactKind, MemoryReadReason, MemoryReadStatus, MemoryScopeKind } from './read-values.ts';

const text = z.string();
const nonEmptyText = text.min(1);
const integer = z.int();
const revision = integer.positive();
const nullableRevision = revision.nullable();
const permission = z.boolean();
const absentStatus = z.undefined();
const audience = z.object({ kind: nonEmptyText, ownerId: nonEmptyText });
const scope = z.object({
  scopeId: nonEmptyText,
  scopeKind: z.enum(MemoryScopeKind),
  ownerId: nonEmptyText,
  audience,
  canRead: permission,
});

/** Web offers only the scopes that Server says this member may read. */
export const memoryScopesSchema = z.object({ scopes: z.array(scope) });

const identity = z.object({ memoryId: nonEmptyText, revision });
const fact = identity.extend({
  text,
  kind: z.enum(MemoryFactKind),
  pinned: z.boolean(),
  expiresAt: text.nullable(),
  savedAt: text,
});

// A limited row names the fact without carrying its private text.
const limited = identity.extend({ reason: z.literal(MemoryReadReason.PageLimit) });
const row = z.union([limited, fact]);
const page = z.object({
  scopeId: nonEmptyText,
  facts: z.array(row),
  returnedCount: integer.nonnegative(),
  nextCursor: text.nullable(),
});

/** A partial page cannot safely determine which results the cursor follows. */
function _matchesCount(reply: z.infer<typeof page>): boolean
{
  return reply.returnedCount === reply.facts.length;
}

/** Reject incomplete pages before the caller uses their next cursor. */
export const memoryPageSchema = page.refine(_matchesCount);

const reference = z.object({ conversationId: nonEmptyText, messageId: nonEmptyText });
const available = z.object({
  status: z.literal(MemoryReadStatus.Available),
  label: text.optional(),
  reference: reference.optional(),
});

// Strip any old label or reference when the source is no longer readable.
const hidden = z.object({
  status: z.enum([MemoryReadStatus.Refused, MemoryReadStatus.Unavailable]),
});
const source = z.discriminatedUnion('status', [available, hidden]);

const visible = z.object({
  status: absentStatus.optional(),
  scopeId: nonEmptyText,
  fact,
  sources: z.array(source),
  canForget: permission,
  canCorrect: permission.optional(),
});

const removed = z.object({
  status: z.literal(MemoryReadStatus.Unavailable),
  scopeId: nonEmptyText.optional(),
  memoryId: nonEmptyText.optional(),
  revision: nullableRevision.optional(),
  reason: nonEmptyText,
});

/** A malformed removal notice must never fall back to showing the old fact. */
export const memoryDetailSchema = z.union([removed, visible]);

/** Only this temporary delay permits a read to repeat while permissions catch up. */
export const memoryPermissionsApplyingSchema = z.object({
  status: z.literal(MemoryReadStatus.Unavailable),
  reason: z.literal(MemoryReadReason.PermissionsApplying),
});
