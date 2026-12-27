/** @file Resume unfinished side conversations after checking the original request. */
import { z } from 'zod';
import { childRequestedEventSchema }
  from '@opencrane/events-conversations-children/request';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { Logger } from '@opencrane/observability/service-logger.types';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ChildRequestOptions as Options } from '@opencrane/conversations-children-requests/types';
import { chatHistory } from '@opencrane/conversations-writes';
import { activateRequestedChild } from '@opencrane/conversations-children-requests/activation';
import { childStartState, recordChildStartFailure } from '@opencrane/conversations-children-requests/failure';
import { createRequestedChild } from '@opencrane/conversations-children-requests';
import { addChildFirstInput } from '@opencrane/conversations-children-requests/first-input';
import {
  ChildRequestClosed,
  ChildRequestChanged,
  ChildRequestRefused,
  ChildRequestRace,
} from '@opencrane/conversations-children-requests/refusals';

const referenceSchema = z.strictObject({
  silo: z.string(), parent_id: chatIdSchema, intent_id: chatIdSchema,
  intent_position: z.coerce.number<string | number>().int().positive().max(Number.MAX_SAFE_INTEGER),
  child_id: chatIdSchema, first_input_id: chatIdSchema,
});

/** PostgreSQL sends a BIGINT as text. A saved event already has a numeric position. */
export type ChildRecoveryRow = z.input<typeof referenceSchema>;
type Reference = z.output<typeof referenceSchema>;
/** Recover the original audience from the joins in the saved request. */
function participantId(join: ChildRequest['initialJoins'][number]) {
  return join.participantId;
}
/** Verify the queue reference against the saved event before using any of its choices. */
async function readIntent(options: Options, reference: Reference) {
  if (reference.silo !== options.silo) {
    throw new Error('Child recovery reference unavailable');
  }
  const subject = `conversation-${reference.parent_id}`;
  const row = await readEventAt(options.store, subject, reference.intent_position,
    performance.now() + 10_000);
  const parsed = childRequestedEventSchema.safeParse(row?.event);
  if (!parsed.success || parsed.data.silo !== options.silo ||
      parsed.data.subject !== subject || parsed.data.id !== reference.intent_id ||
      parsed.data.data.childConversationId !== reference.child_id ||
      parsed.data.data.firstInputId !== reference.first_input_id) {
    throw new Error('Child recovery reference unavailable');
  }
  return parsed.data;
}
/** Finish the saved request without repeating completed stages or starting a turn. */
export async function recoverChildRequest(options: Options, row: ChildRecoveryRow) {
  const reference = referenceSchema.parse(row);
  await recoverReference(options, reference);
}

/** Use the same checked position for a single request and for each row on a page. */
async function recoverReference(options: Options, reference: Reference) {
  const intent = await readIntent(options, reference);
  // Derive every choice from the saved intent, never from the index or a queue row.
  const data = intent.data;
  const input = { conversationId: data.conversationId, sourceMessageId: data.sourceMessageId,
    requestId: data.requestId, assistantId: data.assistantId, payingGroupId: data.payingGroupId,
    allowanceBoundCents: data.allowanceBoundCents,
    participantIds: data.initialJoins.map(participantId) };
  const parent = await chatHistory(options.store, options.silo, data.conversationId);
  const current = childStartState(parent, intent.id);
  if (current.failure) return;
  const child = await chatHistory(options.store, options.silo, data.childConversationId);
  let hasInput = false;
  for (const row of child) {
    if (row.event.id === data.firstInputId) hasInput = true;
  }
  let stage: 'create' | 'first_input' | 'activation' = 'create';
  try {
    if (child.length === 0) await createRequestedChild(options, data.createdBy, input);
    stage = 'first_input';
    if (!hasInput) await addChildFirstInput(options, data.createdBy, input);
    stage = 'activation';
    await activateRequestedChild(options, data.createdBy, input, current.attempt);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const reason = failureReason(error);
    if (!reason) throw error;
    await recordChildStartFailure(options, intent.id, data, stage, reason, current.attempt);
  }
}

/** Keep races and uncertain outcomes eligible for another attempt. */
function failureReason(error: Error) {
  const changed = error instanceof ChildRequestChanged && !(error instanceof ChildRequestRace);
  if (error instanceof ChildRequestClosed) return 'conversation_closed';
  if (error instanceof ChildRequestRefused || isChatRefused(error)) return 'access_refused';
  if (changed) return 'record_changed';
  return undefined;
}

/** Read at most 32 requests and leave uncertain results for a later pass. */
async function recoverPage(options: Options, after: number, logger: Logger, signal: AbortSignal) {
  const page = `SELECT silo, parent_id, intent_id, intent_position, child_id, first_input_id
    FROM child_requests_v4
    WHERE failed_attempt IS NULL AND silo = $1 AND intent_position > $2
    ORDER BY intent_position LIMIT 32`;
  const result = await options.db.query<ChildRecoveryRow>(page, [options.silo, after]);
  let position = 0;
  let retry = false;
  for (const row of result.rows) {
    if (signal.aborted) {
      return { after: position, retry };
    }
    const reference = referenceSchema.parse(row);
    position = reference.intent_position;
    try {
      await recoverReference(options, reference);
    } catch {
      // Keep uncertain outcomes queued. Never log errors containing private input.
      retry = true;
      logger.debug('Saved child request remains queued');
    }
  }
  if (result.rows.length < 32) {
    position = 0;
  }
  return { after: position, retry };
}

export { recoverPage };
