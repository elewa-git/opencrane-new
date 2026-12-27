/**
 * @file Check and describe the moment a person publishes a child chat result to its parent chat.
 */
import { z } from 'zod';
import { childResultPublishedDataSchema }
  from '@opencrane/events-conversations-children/publication';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { AuditRecord } from '@opencrane/protocol-record-history/types';
import { safeAuditId } from './audit-links.ts';

/**
 * Accept the event only if the person who recorded it also published the result. Throw a fixed
 * message otherwise, so private text never reaches an error.
 */
export function publicationAuditData(event: EventEnvelope): Record<string, unknown> {
  const parsed = childResultPublishedDataSchema.safeParse(event.data);
  if (!parsed.success || event.source !== 'opencrane-server' ||
      event.subject !== `conversation-${parsed.data.conversationId}` ||
      event.principal?.kind !== 'human' ||
      event.principal.id !== parsed.data.publishedBy) {
    // Keep rejected private text out of projection errors.
    throw new Error('Invalid publication audit event');
  }
  return parsed.data;
}

/** Give administrators the ids of both chats and the result. The published text stays out. */
export function publicationMetadata(event: EventEnvelope,
  data: Record<string, unknown>): Partial<AuditRecord> {
  if (event.type !== 'conversation.child_result_published') return {};
  return {
    parentConversationId: safeAuditId(data['conversationId']),
    childConversationId: safeAuditId(data['childConversationId']),
    resultEventId: safeAuditId(data['resultEventId']),
    publicationKind: z.enum(['final', 'interim']).parse(data['publicationKind']),
  };
}
