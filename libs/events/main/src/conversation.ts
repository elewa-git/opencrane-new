/** @file Check that conversation records belong to their declared subjects and members. */
import type { EventEnvelope } from './envelope.ts';

/** Match the recorded id exactly. Accept old participant subjects only when reading history. */
export function conversationEventId(event: EventEnvelope): string {
  if (typeof event.data !== 'object' || event.data === null || !event.silo) {
    throw new Error('Invalid conversation identity');
  }
  const id: unknown = Reflect.get(event.data, 'conversationId');
  if (typeof id !== 'string' || !id) throw new Error('Invalid conversation identity');
  const accessChange = [
    'participant.added', 'participant.removed', 'conversation.closed',
  ].includes(event.type);
  const legacySubject = `conversation-${id}`;
  if (event.subject !== legacySubject && !(accessChange && event.subject === `participation-${id}`)) {
    throw new Error('Conversation subject mismatch');
  }
  return id;
}

/** Require a command from the member who owns the saved preference. */
export function validPreferenceIdentity(event: EventEnvelope): boolean {
  if (typeof event.data !== 'object' || event.data === null) return false;
  const memberId: unknown = Reflect.get(event.data, 'memberId');
  return typeof memberId === 'string' && event.subject === `chat-state-${memberId}` &&
    event.principal?.kind === 'human' && event.principal.id === memberId &&
    event.commandId !== undefined;
}
