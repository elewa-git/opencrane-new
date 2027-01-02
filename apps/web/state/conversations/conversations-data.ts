/** @file Choose an assistant session and prepare its messages for the current member. */

import { sessionSlug } from '@opencrane/protocol-chat-directory';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { SessionExecutionMode } from './session-mode.types';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import {
  AssistantKind, ConversationMode, ConversationReadFailure, ConversationStatus,
  SessionLookup, type AgentResume,
} from './list/conversation-list.types';
import { findConversation } from './list/conversation-list.store';
import type { PendingChatMessage } from './requests/pending-message.types';
import { conversationStatus, isAgentTurn } from './turns/chat-state';
import { TurnAuthor, type Turn } from './turns/chat-state.types';

const newSessionTitle = 'New session';
const shortTitleLimit = 24;

/** Keep a new session id for retries and take a copy of the selected attachments. */
export function createPendingMessage(
  text: string, selectedId: string, creationId: string, memoryFree: boolean,
  attachmentIds: string[] = [],
): { pending: PendingChatMessage; creationId: string }
{
  let nextCreationId = creationId;
  if (!selectedId && !nextCreationId) {
    nextCreationId = crypto.randomUUID();
  }
  const conversationId = selectedId || nextCreationId;
  const pending: PendingChatMessage = { id: crypto.randomUUID(), conversationId,
    text: text.trim() };
  if (attachmentIds.length)
    pending.attachmentIds = [...attachmentIds];
  if (memoryFree) {
    pending.executionMode = SessionExecutionMode.memory_free;
  }
  return { pending, creationId: nextCreationId };
}

/** Choose the visible title without revealing a session after access is lost. */
export function workspaceTitle(
  denied: boolean, selected: string,
  turns: { author: string; text: string }[], conversations: ChatConversation[],
): string
{
  if (denied)
    return 'Unavailable';
  if (!selected)
    return newSessionTitle;
  let savedTitle = '';
  for (const conversation of conversations) {
    if (conversation.conversationId === selected && conversation.title
      && conversation.title !== newSessionTitle)
      savedTitle = conversation.title;
  }
  // Show a long saved title in full; short session names still follow the first message.
  if (savedTitle.length > shortTitleLimit)
    return savedTitle;
  for (const turn of turns) {
    if (turn.author === TurnAuthor.You && turn.text)
      return sessionSlug(turn.text);
  }
  return savedTitle || newSessionTitle;
}

/** Find the paying group for the selected assistant session. */
export function selectedSessionPayingGroupId(
  conversations: ChatConversation[], selectedId: string,
): string
{
  const selectedRow = sessionById(conversations, selectedId);
  if (!selectedRow || selectedRow.mode !== ConversationMode.Assistant)
    return '';
  return selectedRow.payingGroupId ?? '';
}

/** Distinguish sessions with a team assistant from other conversations. */
export function isTeamConversation(row: ChatConversation | undefined): boolean
{
  return row?.mode === ConversationMode.Assistant && row.assistantKind === AssistantKind.Team;
}

/** Include a session opened by a saved link once in the current list. */
export function includeRequestedConversation(
  rows: ChatConversation[], requested: ChatConversation,
): ChatConversation[]
{
  for (const row of rows) {
    if (row.conversationId === requested.conversationId)
      return rows;
  }
  return [...rows, requested];
}

/** Look up the saved session before asking for another page or accepting a new draft. */
export function sessionById(
  sessions: ChatConversation[], conversationId: string,
): ChatConversation | undefined
{
  return sessions.find(isSelectedConversation.bind(null, conversationId));
}

/** Match the selected session using its saved identifier. */
function isSelectedConversation(conversationId: string, row: ChatConversation): boolean
{
  return row.conversationId === conversationId;
}

/** Keep assistant sessions with a readable title for the workspace list. */
export function displayAgentSessions(rows: ChatConversation[]): ChatConversation[]
{
  const sessions: ChatConversation[] = [];
  for (const row of rows) {
    if (row.mode !== ConversationMode.Assistant)
      continue;
    const title = row.title?.trim() || newSessionTitle;
    sessions.push({ ...row, title });
  }
  return sessions;
}

/** Resume only a visible assistant session and distinguish a stale list from denied access. */
export async function resumeAgentSession(
  conversationId: string, known: ChatConversation[],
): Promise<AgentResume>
{
  let row = sessionById(known, conversationId);
  if (!row) {
    try {
      row = await findConversation(conversationId) ?? undefined;
    } catch (error) {
      if (error instanceof Error && error.message === ConversationReadFailure.AccessChanged) {
        return { kind: SessionLookup.Denied };
      }
      if (error instanceof Error && error.message === ConversationReadFailure.ListChanged) {
        return { kind: SessionLookup.Changed };
      }
      return { kind: SessionLookup.Unavailable };
    }
  }
  if (row?.mode !== ConversationMode.Assistant)
    return { kind: SessionLookup.Missing };
  const displayed = displayAgentSessions([row]);
  return { kind: SessionLookup.Found, row: displayed[0]! };
}

/** Find the assistant attached to the selected session. */
export function selectedSessionAssistant(
  selected: () => ChatConversation | undefined, ownAssistant: () => string | null,
): string | null
{
  const conversation = selected();
  if (conversation?.mode === ConversationMode.Assistant)
    return conversation.assistantId;
  return ownAssistant();
}

/** Refresh the selected title and status from the latest saved turns. */
export function updateSessionSummaries(
  conversations: ChatConversation[], selected: string, rows: ChatRow[], turns: Turn[],
): ChatConversation[]
{
  let title: string | undefined;
  let latest: Turn | undefined;
  for (const turn of turns) {
    if (isAgentTurn(turn))
      latest = turn;
    if (!title && (turn.author === TurnAuthor.You || turn.author === TurnAuthor.Participant) && turn.text) {
      title = sessionSlug(turn.text);
    }
  }
  let status = conversationStatus(latest?.state);
  for (const row of rows) {
    if (row.type === ConversationEvent.Closed)
      status = ConversationStatus.Closed;
  }
  /** Keep other sessions and an existing title intact while updating the list. */
  function updateConversation(row: ChatConversation): ChatConversation
  {
    if (row.conversationId !== selected)
      return row;
    if (title && (!row.title || row.title === newSessionTitle)) {
      return { ...row, title, status };
    }
    return { ...row, status };
  }
  return conversations.map(updateConversation);
}
