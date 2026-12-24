/** @file Select earlier turns for one requester without passing on replies that used Memory. */
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';

type CompletedExchange = { at: string; member: string; assistant: string[] };
type UnfinishedExchange = { at: string; outcome: 'not_completed' };
export type PrivateContext = {
  exchanges: (CompletedExchange | UnfinishedExchange)[];
  omittedExchanges: number;
};
export const PRIVATE_CONTEXT_LIMIT_BYTES = 24 * 1024;

/** Read event fields only from an object with named values. */
function eventData(row: StoredEvent) {
  const data = row.event.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {};
  }
  const recordSchema = z.record(z.string(), z.unknown());
  return recordSchema.parse(data);
}

/** Exclude turns with recorded Memory from the private text passed to a later turn. */
function recordMemoryTurn(row: StoredEvent, turnIds: Set<string>) {
  if (row.event.type !== 'agent.memory_context_recorded') {
    return;
  }
  const turnId = eventData(row)['turnId'];
  if (typeof turnId === 'string') {
    turnIds.add(turnId);
  }
}

// Read replies across the stream. An earlier turn can finish after the next message is posted.
/** Collect earlier exchanges for this requester within the private context limit. */
export function privateContext(rows: StoredEvent[], message: StoredEvent,
  requesterId: string): PrivateContext | undefined {
  const messages: StoredEvent[] = [];
  const completed = new Set<string>();
  const lost = new Set<string>();
  const memoryTurns = new Set<string>();
  const replies = new Map<string, StoredEvent[]>();
  for (const row of rows) {
    const type = row.event.type;
    recordMemoryTurn(row, memoryTurns);
    if (type === 'message.posted') {
      if (isEarlierMessage(row, message, requesterId)) {
        messages.push(row);
      }
      continue;
    }
    if (!['agent.turn_completed', 'agent.output_lost', 'agent.message_completed'].includes(type)) {
      continue;
    }
    const turnId = eventData(row)['turnId'];
    if (typeof turnId !== 'string' || turnId === message.event.id) {
      continue;
    }
    if (type === 'agent.turn_completed') {
      completed.add(turnId);
    }
    if (type === 'agent.output_lost') {
      lost.add(turnId);
    }
    if (type === 'agent.message_completed') {
      const texts = replies.get(turnId) ?? [];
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
  const result: PrivateContext = { exchanges: [], omittedExchanges: messages.length };
  const newestFirst = messages.reverse();
  for (const earlier of newestFirst) {
    const exchange = exchangeFor(earlier, completed, lost, replies);
    result.exchanges.unshift(exchange);
    result.omittedExchanges--;
    if (Buffer.byteLength(JSON.stringify(result)) > PRIVATE_CONTEXT_LIMIT_BYTES) {
      result.exchanges.shift();
      result.omittedExchanges++;
      break;
    }
  }
  return result;
}

/** Keep incomplete and lost turns from contributing reply text. */
function exchangeFor(message: StoredEvent, completed: Set<string>, lost: Set<string>,
  replies: Map<string, StoredEvent[]>) {
  const at = message.event.time;
  const turnId = message.event.id;
  if (!completed.has(turnId) || lost.has(turnId)) {
    return { at, outcome: 'not_completed' as const };
  }
  const assistant: string[] = [];
  for (const reply of replies.get(turnId) ?? []) {
    const text = conversationUtteranceSchema.parse(reply.event.data);
    assistant.push(text);
  }
  return { at, member: conversationUtteranceSchema.parse(message.event.data), assistant };
}


/** Select the requester's earlier messages and exclude the current input. */
function isEarlierMessage(row: StoredEvent, message: StoredEvent, requesterId: string) {
  const data = eventData(row);
  return row.sequence < message.sequence && row.event.id !== message.event.id
    && data['authorKind'] === 'human' && data['authorId'] === requesterId;
}
