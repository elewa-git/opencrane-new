/** @file Choose an assistant session and prepare its messages for the current member. */

import { conversationStatus, isAgentTurn } from './turns/chat-state';
import { TurnAuthor, type Turn } from './turns/chat-state.types';
import { sessionSlug, type ChatConversation, type ChatRow } from '@opencrane/protocol';
import { SessionExecutionMode } from './session-mode.types';
import { ConversationReadFailure } from './list/conversation-list.types';
import { findConversation } from './list/conversation-list.store';
import type { PendingChatMessage } from './requests/pending-message.types';

/** Keep a new session id for retries and take a copy of the selected attachments. */
export function createPendingMessage(
  text: string, selectedId: string, creationId: string, memoryFree: boolean,
  attachmentIds: string[] = [],
): { pending: PendingChatMessage; creationId: string } {
  let nextCreationId = creationId;
  if (!selectedId && !nextCreationId) {
    nextCreationId = crypto.randomUUID();
  }
  const conversationId = selectedId || nextCreationId;
  const pending: PendingChatMessage = { id: crypto.randomUUID(), conversationId,
    text: text.trim() };
  if (attachmentIds.length) pending.attachmentIds = [...attachmentIds];
  if (memoryFree) {
    pending.executionMode = SessionExecutionMode.memory_free;
  }
  return { pending, creationId: nextCreationId };
}

/** Choose the visible title without revealing a session after access is lost. */
export function workspaceTitle(
  denied: boolean, selected: string,
  turns: { author: string; text: string }[], conversations: ChatConversation[],
): string {
  if (denied) return 'Unavailable';
  if (!selected) return 'New session';
  let savedTitle = '';
  for (const conversation of conversations) {
    if (conversation.conversationId === selected && conversation.title
      && conversation.title !== 'New session') savedTitle = conversation.title;
  }
  // Show a long saved title in full; short session names still follow the first message.
  if (savedTitle.length > 24) return savedTitle;
  for (const turn of turns) {
    if (turn.author === TurnAuthor.You && turn.text) return sessionSlug(turn.text);
  }
  return savedTitle || 'New session';
}

/** Find the paying group for the selected assistant session. */
export function selectedSessionPayingGroupId(
  conversations: ChatConversation[], selectedId: string,
): string {
  const selectedRow = conversations.find(isSelectedConversation.bind(null, selectedId));
  if (!selectedRow || selectedRow.mode !== 'agent_session') return '';
  return selectedRow.payingGroupId ?? '';
}

/** Distinguish sessions with a team assistant from other conversations. */
export function isTeamConversation(row: ChatConversation | undefined): boolean {
  return row?.mode === 'agent_session' && row.assistantKind === 'team';
}

/** Include a session opened by a saved link once in the current list. */
export function includeRequestedConversation(
  rows: ChatConversation[], requested: ChatConversation,
): ChatConversation[] {
  for (const row of rows) {
    if (row.conversationId === requested.conversationId) return rows;
  }
  return [...rows, requested];
}

/** Match the selected session using its saved identifier. */
function isSelectedConversation(conversationId: string, row: ChatConversation): boolean {
  return row.conversationId === conversationId;
}

/** Keep assistant sessions with a readable title for the workspace list. */
export function displayAgentSessions(rows: ChatConversation[]): ChatConversation[] {
  const sessions: ChatConversation[] = [];
  for (const row of rows) {
    if (row.mode !== 'agent_session') continue;
    const title = row.title?.trim() || 'New session';
    sessions.push({ ...row, title });
  }
  return sessions;
}

type AgentResume = { kind: 'found'; row: ChatConversation }
  | { kind: 'missing' } | { kind: 'denied' } | { kind: 'unavailable' }
  | { kind: 'changed' };

/** Resume only a visible assistant session and distinguish a stale list from denied access. */
export async function resumeAgentSession(
  conversationId: string, known: ChatConversation[],
): Promise<AgentResume> {
  let row = known.find(candidate => candidate.conversationId === conversationId);
  if (!row) {
    try {
      row = await findConversation(conversationId) ?? undefined;
    } catch (error) {
      if (error instanceof Error && error.message === ConversationReadFailure.AccessChanged) {
        return { kind: 'denied' };
      }
      if (error instanceof Error && error.message === ConversationReadFailure.ListChanged) {
        return { kind: 'changed' };
      }
      return { kind: 'unavailable' };
    }
  }
  if (row?.mode !== 'agent_session') return { kind: 'missing' };
  const displayed = displayAgentSessions([row]);
  return { kind: 'found', row: displayed[0]! };
}

/** Find the assistant attached to the selected session. */
export function selectedSessionAssistant(
  selected: () => ChatConversation | undefined, ownAssistant: () => string | null,
): string | null {
  const conversation = selected();
  if (conversation?.mode === 'agent_session') return conversation.assistantId;
  return ownAssistant();
}

/** Refresh the selected title and status from the latest saved turns. */
export function updateSessionSummaries(
  conversations: ChatConversation[], selected: string, rows: ChatRow[], turns: Turn[],
): ChatConversation[] {
  let title: string | undefined;
  let latest: Turn | undefined;
  for (const turn of turns) {
    if (isAgentTurn(turn)) latest = turn;
    if (!title && (turn.author === TurnAuthor.You || turn.author === TurnAuthor.Participant) && turn.text) {
      title = sessionSlug(turn.text);
    }
  }
  let status = conversationStatus(latest?.state);
  for (const row of rows) {
    if (row.type === 'conversation.closed') status = 'closed';
  }
  /** Keep other sessions and an existing title intact while updating the list. */
  function updateConversation(row: ChatConversation): ChatConversation {
    if (row.conversationId !== selected) return row;
    if (title && (!row.title || row.title === 'New session')) {
      return { ...row, title, status };
    }
    return { ...row, status };
  }
  return conversations.map(updateConversation);
}
