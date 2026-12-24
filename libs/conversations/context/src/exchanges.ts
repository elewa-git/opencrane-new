/** @file Supply the text or outcome of a turn after the caller has checked its audience. */
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';

import { incompleteExchange } from './context.types.ts';
import type { ConversationContext, Exchange, Turn } from './context.types.ts';

/** Keep the JSON supplied with a new turn within the history size limit. */
export const maximumBytes = 24 * 1024;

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
  const member = conversationUtteranceSchema.parse(turn.message.event.data);
  return { at, member, assistant };
}

/**
 * Prepend one older exchange if the whole history still fits when encoded.
 * Stop at the first refusal so the history has no gaps between included requests.
 */
export function includeExchange(result: ConversationContext, turn: Turn): boolean
{
  const exchange = exchangeFor(turn);
  result.exchanges.unshift(exchange);
  result.omittedExchanges--;
  const encoded = JSON.stringify(result);
  if (Buffer.byteLength(encoded) <= maximumBytes)
    return true;
  result.exchanges.shift();
  result.omittedExchanges++;
  return false;
}
