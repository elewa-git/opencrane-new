/** @file Select earlier turns for one requester without passing on replies that used Memory. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { memoryContextEvent } from '@opencrane/events/memory-context';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { data as eventFields } from '@opencrane/events-envelope/fields';

import type { ConversationContext, Turn } from './context.types.ts';
import { includeExchange } from './exchanges.ts';

const privateReports = new Set<string>([
  ComputerReportType.TurnCompleted,
  ComputerReportType.OutputLost,
  ComputerReportType.MessageCompleted,
]);

/** Read event fields only from an object with named values. */
function eventData(row: StoredEvent): EventPayload
{
  const data = row.event.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {};
  }
  return eventFields(row.event);
}

/** Exclude turns with recorded Memory from the private text passed to a later turn. */
function recordMemoryTurn(row: StoredEvent, turnIds: Set<string>)
{
  if (row.event.type !== memoryContextEvent.type) {
    return;
  }
  const turnId = eventData(row)['turnId'];
  if (typeof turnId === 'string') {
    turnIds.add(turnId);
  }
}

/** Ignore unrelated reports and the current turn before collecting reply text. */
function earlierTurnId(row: StoredEvent, currentId: string): string | undefined
{
  if (!privateReports.has(row.event.type))
    return undefined;
  const turnId = eventData(row)['turnId'];
  if (typeof turnId !== 'string' || turnId === currentId)
    return undefined;
  return turnId;
}

/**
 * Collect earlier exchanges for this requester within the private context limit.
 * Include later replies to an earlier request, even after the next message arrives.
 */
export function privateContext(rows: StoredEvent[], message: StoredEvent,
  requesterId: string): ConversationContext | undefined
{
  const messages: StoredEvent[] = [];
  const completed = new Set<string>();
  const lost = new Set<string>();
  const memoryTurns = new Set<string>();
  const replies = new Map<string, StoredEvent[]>();
  for (const row of rows) {
    const type = row.event.type;
    recordMemoryTurn(row, memoryTurns);
    if (type === ConversationEventType.MessagePosted) {
      if (isEarlierMessage(row, message, requesterId)) {
        messages.push(row);
      }
      continue;
    }
    const turnId = earlierTurnId(row, message.event.id);
    if (turnId === undefined)
      continue;
    if (type === ComputerReportType.TurnCompleted) {
      completed.add(turnId);
    }
    if (type === ComputerReportType.OutputLost) {
      lost.add(turnId);
    }
    if (type === ComputerReportType.MessageCompleted) {
      const texts: StoredEvent[] = replies.get(turnId) ?? [];
      texts.push(row);
      replies.set(turnId, texts);
    }
  }
  // Exclude the whole turn before reading prose, including replies saved before its first recall.
  for (const turnId of memoryTurns) {
    replies.delete(turnId);
  }
  if (!messages.length) {
    return undefined;
  }
  const result: ConversationContext = { exchanges: [], omittedExchanges: messages.length };
  const newestFirst = messages.reverse();
  for (const earlier of newestFirst) {
    const turnId = earlier.event.id;
    const turn: Turn = {
      message: earlier,
      replies: replies.get(turnId) ?? [],
      completed: completed.has(turnId),
      lost: lost.has(turnId),
    };
    if (!includeExchange(result, turn))
      break;
  }
  return result;
}

/** Select the requester's earlier messages and exclude the current input. */
function isEarlierMessage(row: StoredEvent, message: StoredEvent, requesterId: string)
{
  const data = eventData(row);
  return row.sequence < message.sequence && row.event.id !== message.event.id
    && data['authorKind'] === PrincipalKind.Human && data['authorId'] === requesterId;
}
