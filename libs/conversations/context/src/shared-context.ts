/** @file Rebuild the shared discussion as it stood before the current turn first started. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ConversationEventType } from '@opencrane/events/chat-event-type';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { MessageContentType } from '@opencrane/events-conversations-turns/fields';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { data as eventFields } from '@opencrane/events-envelope/fields';

import { incompleteExchange } from './context.types.ts';
import type { ConversationContext, Exchange, Turn } from './context.types.ts';

const interruptedTurns = new Set<string>([
  ComputerReportType.OutputLost,
  ComputerReportType.TurnFailed,
  ConversationEventType.TurnStopRequested,
]);
const maximumBytes = 24 * 1024;

/** Select earlier shared exchanges as they stood when this turn first started. */
export function sharedContext(
  rows: StoredEvent[],
  message: StoredEvent,
): ConversationContext | undefined
{
  const turns = new Map<string, Turn>();
  for (const row of rows) {
    const data = eventFields(row.event);
    const turnId = data['turnId'];
    // Keep retries stable when more reports arrive after the first saved start.
    if (row.event.type === ComputerReportType.TurnStarted && turnId === message.event.id) {
      break;
    }
    if (row.event.type === ConversationEventType.MessagePosted) {
      if (row.sequence < message.sequence && data['authorKind'] === PrincipalKind.Human
        && isText(data)) {
        const turn: Turn = { message: row, replies: [], completed: false, lost: false };
        turns.set(row.event.id, turn);
      }
      continue;
    }
    const turn = typeof turnId === 'string' ? turns.get(turnId) : undefined;
    if (turn) {
      applyReport(turn, row, data);
    }
  }
  if (!turns.size) {
    return undefined;
  }
  const result: ConversationContext = { exchanges: [], omittedExchanges: turns.size };
  const newestFirst = [...turns.values()];
  newestFirst.reverse();
  for (const turn of newestFirst) {
    const exchange = exchangeFor(turn);
    result.exchanges.unshift(exchange);
    result.omittedExchanges--;
    if (Buffer.byteLength(JSON.stringify(result)) > maximumBytes) {
      result.exchanges.shift();
      result.omittedExchanges++;
      break;
    }
  }
  return result;
}

/** Limit shared prose to text and Markdown messages. */
function isText(data: EventPayload)
{
  return data['contentType'] === MessageContentType.Text
    || data['contentType'] === MessageContentType.Markdown;
}

/** Track whether the turn completed with all its replies available. */
function applyReport(turn: Turn, row: StoredEvent, data: EventPayload)
{
  const type = row.event.type;
  if (type === ComputerReportType.TurnCompleted) {
    turn.completed = true;
  }
  if (interruptedTurns.has(type)) {
    turn.lost = true;
  }
  if (type === ComputerReportType.MessageCompleted && isText(data)) {
    turn.replies.push(row);
  }
}

/** Replace an incomplete or lost exchange with its outcome. */
function exchangeFor(turn: Turn): Exchange
{
  const at = turn.message.event.time;
  if (!turn.completed || turn.lost) {
    return { at, outcome: incompleteExchange };
  }
  const assistant: string[] = [];
  for (const reply of turn.replies) {
    const text = conversationUtteranceSchema.parse(reply.event.data);
    assistant.push(text);
  }
  return { at, member: conversationUtteranceSchema.parse(turn.message.event.data), assistant };
}
