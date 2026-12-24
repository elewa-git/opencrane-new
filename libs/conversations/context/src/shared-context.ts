/** @file Rebuild the shared discussion as it stood before the current turn first started. */
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';

const maximumBytes = 24 * 1024;
type Exchange = { at: string; member: string; assistant: string[] }
  | { at: string; outcome: 'not_completed' };
type Turn = { message: StoredEvent; replies: StoredEvent[]; completed: boolean; lost: boolean };

/** Select earlier shared exchanges as they stood when this turn first started. */
export function sharedContext(rows: StoredEvent[], message: StoredEvent) {
  const turns = new Map<string, Turn>();
  for (const row of rows) {
    const recordSchema = z.record(z.string(), z.unknown());
    const data = recordSchema.parse(row.event.data);
    const turnId = data['turnId'];
    // Keep retries stable when more reports arrive after the first saved start.
    if (row.event.type === 'agent.turn_started' && turnId === message.event.id) {
      break;
    }
    if (row.event.type === 'message.posted') {
      if (row.sequence < message.sequence && data['authorKind'] === 'human'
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
  const result = { exchanges: [] as Exchange[], omittedExchanges: turns.size };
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
function isText(data: Record<string, unknown>) {
  return data['contentType'] === 'text' || data['contentType'] === 'markdown';
}

/** Track whether the turn completed with all its replies available. */
function applyReport(turn: Turn, row: StoredEvent, data: Record<string, unknown>) {
  const type = row.event.type;
  if (type === 'agent.turn_completed') {
    turn.completed = true;
  }
  if (['agent.output_lost', 'agent.turn_failed', 'agent.turn_stop_requested'].includes(type)) {
    turn.lost = true;
  }
  if (type === 'agent.message_completed' && isText(data)) {
    turn.replies.push(row);
  }
}

/** Replace an incomplete or lost exchange with its outcome. */
function exchangeFor(turn: Turn): Exchange {
  const at = turn.message.event.time;
  if (!turn.completed || turn.lost) {
    return { at, outcome: 'not_completed' };
  }
  const assistant: string[] = [];
  for (const reply of turn.replies) {
    const text = conversationUtteranceSchema.parse(reply.event.data);
    assistant.push(text);
  }
  return { at, member: conversationUtteranceSchema.parse(turn.message.event.data), assistant };
}
