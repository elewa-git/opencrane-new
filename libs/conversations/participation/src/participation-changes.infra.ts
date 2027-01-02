/**
 * @file Follow the joins and removals recorded on a conversation's participation stream.
 *
 * Reading only this stream keeps access checks quick however long the conversation is.
 */
import { z } from 'zod';

import { ChatStream, conversationEventId } from '@opencrane/events-conversations/identity';
import { authorityDeadline } from '@opencrane/authz-checks/authority-deadline';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ConversationEventType } from '@opencrane/events-conversations/names';

import type { Change, Changes } from './models/participation-change.model.ts';

const participantFields = { participantId: z.string() };

const participant = z.object(participantFields);

/** Keep each conversation's changes in a separate map. */
function emptyChanges(): Changes {
  return new Map<string, Change>();
}

/** Keep the earliest join after the latest removal and track the last change. */
export function addChange(changes: Changes, row: StoredEvent)
{
  const event = row.event;
  if (event.type === ConversationEventType.Closed) {
    conversationEventId(event);
    return;
  }
  if (event.type !== ConversationEventType.ParticipantAdded &&
      event.type !== ConversationEventType.ParticipantRemoved) {
    throw new Error('Invalid participation event');
  }
  conversationEventId(event);
  const memberId = participant.parse(event.data).participantId;
  const previous = changes.get(memberId);
  let changeRow = row;
  let hasRemoval = previous?.hasRemoval ?? false;
  if (event.type === ConversationEventType.ParticipantRemoved) {
    hasRemoval = true;
  } else if (previous?.row.event.type === ConversationEventType.ParticipantAdded) {
    changeRow = previous.row;
  }
  const change = { row: changeRow, hasRemoval, position: row.sequence };
  changes.set(memberId, change);
}

/** Count the participants whose changes use the summary allowance. */
function changeCount(changes: Changes) {
  return changes.size;
}

/** Let callers change their copy without affecting the saved summary. */
export function copyChanges(changes: Changes)
{
  return new Map(changes);
}

/** Remember participant changes for recent conversations so each check reads only new events. */
export const changesKind: SummaryKind<Changes> = {
  name: 'conversation-participation', keep: 256, empty: emptyChanges, add: addChange,
  budget: { limit: 8192, size: changeCount },
};

/** Read only the participation stream for changes since the last check. */
export function participationChanges(store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string, conversationId: string, deadline = authorityDeadline(performance.now()))
{
  return readStreamSummary(store, silo, `${ChatStream.Participation}-${conversationId}`,
    changesKind, deadline, copyChanges);
}
