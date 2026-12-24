/** @file Check how a Computer identifies the private Recall thread waiting for tools. */

import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';

const receiptId = recordIdSchema;

/** Check the owner, thread, generation and expiry before accepting a Recall receipt. */
export const recallReceipt = z.strictObject({
  type: z.enum(['recall_pending', 'recall_loaded']), loadId: z.uuid(),
  silo: receiptId, requesterId: receiptId, assistantId: receiptId, computerId: receiptId,
  conversationId: receiptId, turnId: receiptId, threadId: receiptId,
  generation: z.int().positive(), inputGeneration: z.int().positive(), expiresAt: z.int().positive(),
});
