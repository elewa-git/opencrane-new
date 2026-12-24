/** @file Check the dates, dispatch evidence and retry status visible to a participant. */
import { z } from 'zod';

import { toolDispatchRecordedDataSchema } from '@opencrane/events/tool-dispatch';

import { CallRetry } from './original-call.types.ts';

const dispatch = toolDispatchRecordedDataSchema.shape;
const text = z.string();
const instant = z.iso.datetime();
const optionalTime = instant.optional();
const attempt = z.strictObject({
  requestId: text.min(1),
  usedAt: instant,
  startedAt: optionalTime,
  observedAt: optionalTime,
  outcome: dispatch.outcome.optional(),
  evidence: dispatch.evidence.optional(),
});

/** Keep arguments, results and credentials out of the original call reply. */
export const originalCallStatusSchema = z.strictObject({
  // The reader checks that both fields name the same original request.
  logicalRequestId: dispatch.logicalRequestId,
  approvalId: dispatch.logicalRequestId,
  turnId: text,
  requesterId: text,
  requestedAt: instant,
  expiresAt: instant,
  decidedAt: optionalTime,
  endedAt: optionalTime,
  attempts: z.array(attempt),
  retry: z.enum(CallRetry),
});
