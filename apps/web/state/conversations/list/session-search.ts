/** @file Match the workspace search to sessions already visible to this member. */

import type { Signal } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { isTeamConversation } from '../conversations-data';

/** Keep shared assistant sessions in their own section of the conversation list. */
export function teamSessions(rows: Signal<ChatConversation[]>) {
  return rows().filter(isTeamConversation);
}

/** Choose private assistant sessions for the personal section of the list. */
export function personalSessions(rows: Signal<ChatConversation[]>) {
  /** Exclude colleague conversations and sessions with a team assistant. */
  function personal(row: ChatConversation) {
    return row.mode === 'agent_session' && row.assistantKind !== 'team';
  }
  return rows().filter(personal);
}

/** Search only the conversations already available to this member. */
export function findSessions(rows: Signal<ChatConversation[]>, search: Signal<string>) {
  const query = search().trim().toLocaleLowerCase('en-GB');
  /** Accept a partial conversation reference even when the conversation has no title. */
  function matches(row: ChatConversation): boolean {
    const title = row.title ?? '';
    return row.conversationId.toLowerCase().includes(query)
      || title.toLocaleLowerCase('en-GB').includes(query);
  }
  return rows().filter(matches);
}
