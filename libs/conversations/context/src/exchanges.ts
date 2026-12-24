/** @file Supply the text or outcome of a turn after the caller has checked its audience. */
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';

import { incompleteExchange } from './context.types.ts';
import type { Exchange, Turn } from './context.types.ts';

/** Keep the JSON supplied with a new turn within the history size limit. */
export const maximumBytes = 24 * 1024;

/** Replace an incomplete or lost exchange with its outcome. */
export function exchangeFor(turn: Turn): Exchange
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
