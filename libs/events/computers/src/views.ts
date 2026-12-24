/** @file Check desktop view leases, refusals and the reasons a session ended. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

// A view is a lease, never permission to control the desktop.
/** Bind a read-only desktop view to one member, Computer generation and expiry. */
export const computerViewDataSchema = z.object({ sessionId: id, conversationId: id, computerId: id,
  assistantId: id, memberId: id, generation: z.int().positive(), expiresAt: z.iso.datetime({ offset: true }) }).strict();
/** Check the reason a read-only session ended as well as its original lease. */
export const computerViewStoppedDataSchema = computerViewDataSchema.extend({ reason: z.enum([
  'disconnected', 'access_changed', 'expired', 'protocol', 'slow_viewer', 'upstream', 'shutdown', 'unavailable',
]) });

/** Record why the proxy refused a desktop view before providing access. */
export const computerViewRefusedDataSchema = z.object({
  attemptId: id,
  reason: z.enum(['admission', 'upgrade', 'capacity', 'unavailable']),
  conversationId: id.optional(),
}).strict();
