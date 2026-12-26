/** @file Limit saved native refusals to the request identity, kind and outcome. */

import { z } from 'zod';
import { NativeRequestKind, NativeRequestOutcome } from '@opencrane/events-conversations-reports/native';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { isToolCallText } from '@opencrane/events-tools-calls/text';

const requestIdText = z.string();
const nativeRequestId = requestIdText.refine(isToolCallText);

/** Reject unexpected fields so no request arguments are recorded. */
export const agentNativeRequestRefusedDataSchema = z.strictObject({
  conversationId: recordIdSchema,
  turnId: recordIdSchema,
  nativeRequestId,
  requestKind: z.enum(NativeRequestKind),
  outcome: z.enum(NativeRequestOutcome),
});
