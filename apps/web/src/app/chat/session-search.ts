import type { Signal } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol';
import { isTeamConversation } from './conversations-data';

export function teamSessions(rows: Signal<ChatConversation[]>) {
  return rows().filter(isTeamConversation);
}

export function personalSessions(rows: Signal<ChatConversation[]>) {
  function personal(row: ChatConversation) {
    return row.mode === 'agent_session' && row.assistantKind !== 'team';
  }
  return rows().filter(personal);
}

export function findSessions(rows: Signal<ChatConversation[]>, search: Signal<string>) {
  const query = search().trim().toLocaleLowerCase('en-GB');
  function matches(row: ChatConversation): boolean {
    const title = row.title ?? '';
    return row.conversationId.toLowerCase().includes(query)
      || title.toLocaleLowerCase('en-GB').includes(query);
  }
  return rows().filter(matches);
}
