/** @file Find earlier participant requests so a repeated one returns its first result. */
import { ChatStream, conversationEventId } from '@opencrane/events-conversations/identity';
import type { SummaryKind } from '@opencrane/event-store-reads-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';

import type { Commands } from './models/participant-command.model.ts';

/** Start a new index of participant requests for this chat. */
function emptyCommands(): Commands {
  return new Map<string, number>();
}

/** Keep the saved position so a retry can check the original change. */
function addCommand(commands: Commands, row: StoredEvent)
{
  const conversationId = conversationEventId(row.event);
  if (row.event.subject !== `${ChatStream.Participation}-${conversationId}`) {
    throw new Error('Participant command subject changed');
  }
  commands.set(row.event.id, row.sequence);
}

/** Count saved request IDs against the cache limit. */
function commandCount(commands: Commands) {
  return commands.size;
}

/** Remember participant requests for recent conversations so a retry needs only new events. */
export const commandsKind: SummaryKind<Commands> = {
  name: 'participant-commands', keep: 64, empty: emptyCommands, add: addCommand,
  budget: { limit: 8192, size: commandCount },
};
