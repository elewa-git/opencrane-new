/** @file Start the list of chat participants from the event that created the chat. */
import { conversationCreatedDataSchema, conversationParticipantIds }
  from '@opencrane/events-conversations-membership';
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Start each original participant's join at the saved creation event. */
export function conversationParticipation(creation: StoredEvent) {
  const created = conversationCreatedDataSchema.parse(creation.event.data);
  const participantIds = conversationParticipantIds(created);
  const joins = new Map<string, StoredEvent>();
  for (const participantId of participantIds) {
    joins.set(participantId, creation);
  }
  return { created, joins };
}
