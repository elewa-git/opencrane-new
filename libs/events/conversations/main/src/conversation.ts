/** @file Check that conversation records belong to their declared subjects and members. */
import { z } from 'zod';

import { ConversationEventType } from './chat-event-type.ts';
import { principalSchema } from '@opencrane/events-envelope';
import type { EventInput } from '@opencrane/events-envelope/types';

/** Name the event streams whose contents belong to a chat. */
export const ChatStream = {
  /** Hold messages and the assistant's work. */
  Conversation: 'conversation',
  /** Hold changes to who may take part. */
  Participation: 'participation',
} as const;

const text = z.string();
const conversationIdentity = z.object({ conversationId: text.min(1) });
const preferenceOwner = z.object({ memberId: text });
const human = principalSchema.shape.kind.enum.human;
const participationChanges = new Set<string>([
  ConversationEventType.ParticipantAdded,
  ConversationEventType.ParticipantRemoved,
  ConversationEventType.Closed,
]);

/** Read the saved ID only when the subject matches the current or earlier stream. */
export function conversationEventId<Payload>(event: EventInput<Payload>): string
{
  const identity = conversationIdentity.safeParse(event.data);
  if (!identity.success || !event.silo) {
    throw new Error('Invalid conversation identity');
  }
  const id = identity.data.conversationId;
  const accessChange = participationChanges.has(event.type);
  const legacySubject = `${ChatStream.Conversation}-${id}`;
  if (event.subject !== legacySubject && !(accessChange && event.subject === `${ChatStream.Participation}-${id}`)) {
    throw new Error('Conversation subject mismatch');
  }
  return id;
}

/** Keep archive and read choices on the member’s own stream across all conversations. */
export const conversationPreferenceStream = 'chat-state';

/** Use the same subject to save, replay and check choices for the current member. */
export function conversationPreferenceSubject(memberId: string): string
{
  return `${conversationPreferenceStream}-${memberId}`;
}

/** Require a command from the member who owns the saved preference. */
export function validPreferenceIdentity<Payload>(event: EventInput<Payload>): boolean
{
  const owner = preferenceOwner.safeParse(event.data);
  if (!owner.success) {
    return false;
  }
  const memberId = owner.data.memberId;
  return event.subject === conversationPreferenceSubject(memberId) &&
    event.principal?.kind === human && event.principal.id === memberId &&
    event.commandId !== undefined;
}
