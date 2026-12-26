/** @file Check how a Computer identifies the private Recall thread waiting for tools. */

import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Name the two receipts and the intervening request on the private Recall connection. */
export const RecallMessage = {
  /** Ask Server to check the identity of the thread waiting for tools. */
  Pending: 'recall_pending',
  /** Supply only the reviewed tools for the matching private thread. */
  Load: 'recall_load',
  /** Confirm that the authorised tools are ready for this thread. */
  Loaded: 'recall_loaded',
  /** Report a failed request without disclosing the private thread or its tools. */
  Refused: 'recall_refused',
} as const;

const receiptId = recordIdSchema;
const integer = z.int();
const sequence = integer.positive();

/** Check the owner, thread, generation and expiry before accepting a Recall receipt. */
export const recallReceipt = z.strictObject({
  type: z.enum([RecallMessage.Pending, RecallMessage.Loaded]), loadId: z.uuid(),
  silo: receiptId, requesterId: receiptId, assistantId: receiptId, computerId: receiptId,
  conversationId: receiptId, turnId: receiptId, threadId: receiptId,
  generation: sequence, inputGeneration: sequence, expiresAt: sequence,
});
