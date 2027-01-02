/** @file Choose which events a handler must process one after another. */
import { conversationEventId } from '@opencrane/events-conversations/identity';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { HandlerName } from '@opencrane/events/handlers';

/** Keep creation and participation changes in event order across their two streams. */
export function handlerJobKey(handler: HandlerName, event: EventEnvelope): string {
  if (handler === 'prepare-gateway-configuration') {
    return `gateway-config-${event.silo}`;
  }
  const conversationEvent = ['conversation.created', 'participant.added', 'participant.removed'];
  if (handler === 'update-openfga' && conversationEvent.includes(event.type)) {
    return `conversation-${conversationEventId(event)}`;
  }
  return event.subject;
}
