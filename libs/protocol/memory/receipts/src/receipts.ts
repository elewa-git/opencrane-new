/** @file Check replies to Memory writes and status requests before a store uses them. */
import { z } from 'zod';

import {
  MemoryBusyReply,
  MemoryChangeOperation,
  MemoryChangeOutcome,
  MemoryCleanupStatus,
} from './receipt-values.ts';

const text = z.string();
const nonEmptyText = text.min(1);
const integer = z.int();
const revisionNumber = integer.positive();
const revision = z.object({
  scopeId: nonEmptyText,
  memoryId: nonEmptyText,
  revision: revisionNumber,
});

const saved = revision.extend({
  outcome: z.literal(MemoryChangeOutcome.Saved),
  savedAt: nonEmptyText,
});

const failed = z.object({ outcome: z.literal(MemoryChangeOutcome.Failed) });
const conflict = z.object({ outcome: z.literal(MemoryChangeOutcome.Conflict) });
const unconfirmed = z.object({ outcome: z.literal(MemoryChangeOutcome.Unconfirmed) });

/** Only a busy response allows the same command to be sent again. */
export const memoryBusySchema = z.object({
  status: z.literal(MemoryBusyReply.Unavailable),
  reason: z.literal(MemoryBusyReply.RetryLater),
});

/** Require the new revision and save time before Web confirms a stored fact. */
export const memorySaveResultSchema = z.discriminatedUnion('outcome', [
  saved, failed, unconfirmed,
]);

const corrected = revision.extend({
  operation: z.literal(MemoryChangeOperation.Correct),
  outcome: z.literal(MemoryChangeOutcome.Accepted),
  acceptedAt: nonEmptyText,
  cleanupStatus: z.enum([
    MemoryCleanupStatus.Pending,
    MemoryCleanupStatus.Completed,
    MemoryCleanupStatus.Unavailable,
  ]),
});

/** Distinguish an accepted correction from a conflict or an uncertain reply. */
export const memoryCorrectionResultSchema = z.discriminatedUnion('outcome', [
  corrected, conflict, unconfirmed,
]);

const hidden = revision.extend({
  operation: z.literal(MemoryChangeOperation.Forget),
  outcome: z.literal(MemoryChangeOutcome.Accepted),
  hidden: z.literal(true),
});

const awaitingCleanup = hidden.extend({
  cleanupStatus: z.enum([MemoryCleanupStatus.Pending, MemoryCleanupStatus.Unavailable]),
});

const forgotten = hidden.extend({
  cleanupStatus: z.literal(MemoryCleanupStatus.Forgotten),
  forgottenAt: nonEmptyText,
});

/** A hidden fact can still be waiting for cleanup. Only completed cleanup has a date. */
export const memoryForgetResultSchema = z.union([
  awaitingCleanup, forgotten, conflict, unconfirmed,
]);
