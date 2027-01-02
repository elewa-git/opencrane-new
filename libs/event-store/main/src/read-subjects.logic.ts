/** @file Choose which NATS subject to read for one item, one category or one conversation. */
import { wireSubject } from './contract.ts';

/** Accept a whole category such as member-* as well as one item. */
export function readSubject(subject: string): string
{
  const category = /^(chat-state|[a-z]+)-\*$/u.exec(subject);
  return category ? `ev.${category[1]}.*` : wireSubject(subject);
}

/**
 * Widen a conversation read to include its close, which may be saved with participation. The caller
 * must then skip the other events that this wider read returns.
 */
export function conversationReadSubject(subject: string, includeConversationCloses: boolean): string
{
  const wire = readSubject(subject);
  if (!includeConversationCloses)
    return wire;
  if (!subject.startsWith('conversation-') || subject.endsWith('-*')) {
    throw new Error('Closing activity requires one conversation');
  }
  const conversationId = subject.slice('conversation-'.length);
  // Use one indexed query for both close formats. Filter other categories before returning rows.
  return `ev.*.${conversationId}`;
}
