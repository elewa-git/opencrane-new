/**
 * @file Define a saved event and the checks that make it safe to read back.
 *
 * Nearly every reader in the system receives these records. Nothing here needs a NATS connection.
 */
import { parseEventByType } from "@opencrane/events/parse";
import type { EventEnvelope } from "@opencrane/events-envelope/types";

/** Identify a saved event by its position in the log. */
export interface StoredEvent {
  /** Give the event's place in the whole log, not only in its own stream. */
  sequence: number;
  /** Hold the event after its type and fields have been checked. */
  event: EventEnvelope;
}

/** Events use names like member-alice; NATS changes that to ev.member.alice. */
export function wireSubject(subject: string): string {
  const parts = /^(chat-state|[a-z]+)-([^.*>\s]+)$/.exec(subject);
  if (!parts) {
    throw new Error("Invalid entity subject");
  }
  return `ev.${parts[1]}.${parts[2]}`;
}

/** Identify invalid stored records without disclosing their contents to a caller. */
export const invalidStoredEventMessage = 'Invalid stored event';

/** Check the recorded event and its stream before allowing replay. */
export function decodeEvent(data: Uint8Array, subject: string): EventEnvelope
{
  const decoder = new TextDecoder();
  const text = decoder.decode(data);
  const parsed = parseEventByType(JSON.parse(text));
  if (!parsed.success || wireSubject(parsed.event.subject) !== subject) {
    throw new Error(invalidStoredEventMessage);
  }
  return parsed.event;
}

/**
 * Recognise a repeated command by who sent it, its ID and where it writes. The contents are not
 * compared, so a caller that needs matching contents must check them.
 */
export function sameCommand(a: EventEnvelope, b: EventEnvelope): boolean {
  return (
    a.silo === b.silo &&
    a.commandId === b.commandId &&
    a.subject === b.subject &&
    a.principal?.id === b.principal?.id &&
    a.principal?.kind === b.principal?.kind
  );
}

/** Keep a conversation's own events and its close, which newer versions save with participation. */
export function matchesConversationRead(event: EventEnvelope, subject: string): boolean {
  if (event.subject === subject) return true;
  const conversationId = subject.slice('conversation-'.length);
  return event.subject === `participation-${conversationId}` &&
    event.type === 'conversation.closed';
}
