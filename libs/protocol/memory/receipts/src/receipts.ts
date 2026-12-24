/** @file Check replies to Memory writes and status requests before a store uses them. */
import { z } from 'zod';

const revision = z.object({
  scopeId: z.string().min(1),
  memoryId: z.string().min(1),
  revision: z.int().positive(),
});

const saved = revision.extend({
  outcome: z.literal('saved'),
  savedAt: z.string().min(1),
});

const failed = z.object({ outcome: z.literal('failed') });
const conflict = z.object({ outcome: z.literal('conflict') });
const unconfirmed = z.object({ outcome: z.literal('unknown') });

/** Only a busy response allows the same command to be sent again. */
export const memoryBusySchema = z.object({
  status: z.literal('unavailable'),
  reason: z.literal('memory_busy'),
});

/** Require the new revision and save time before Web confirms a stored fact. */
export const memorySaveResultSchema = z.discriminatedUnion('outcome', [
  saved, failed, unconfirmed,
]);

const corrected = revision.extend({
  operation: z.literal('correct'),
  outcome: z.literal('accepted'),
  acceptedAt: z.string().min(1),
  cleanupStatus: z.enum(['pending', 'completed', 'unavailable']),
});

/** Distinguish an accepted correction from a conflict or an uncertain reply. */
export const memoryCorrectionResultSchema = z.discriminatedUnion('outcome', [
  corrected, conflict, unconfirmed,
]);

const hidden = revision.extend({
  operation: z.literal('forget'),
  outcome: z.literal('accepted'),
  hidden: z.literal(true),
});

const awaitingCleanup = hidden.extend({
  cleanupStatus: z.enum(['pending', 'unavailable']),
});

const forgotten = hidden.extend({
  cleanupStatus: z.literal('forgotten'),
  forgottenAt: z.string().min(1),
});

/** A hidden fact can still be waiting for cleanup. Only completed cleanup has a date. */
export const memoryForgetResultSchema = z.union([
  awaitingCleanup, forgotten, conflict, unconfirmed,
]);
