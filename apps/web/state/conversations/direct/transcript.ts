/** @file Find saved human messages and stitch history and live updates together. */

import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { ConversationMode } from '../list/conversation-list.types';
import type { DirectMode, DirectHistory } from './requests/chat-api.types';
import {
  ParticipantEvent, type ParticipantChange,
} from './updates/direct-update.types';

/** Keep live rows only when they advanced beyond a snapshot of the same visible history. */
export function hasNewerLiveMessages(feed: DirectHistory,
  rows: ChatRow[], generation: number, previousPosition: number): boolean
{
  if (feed.visibilityChanged || feed.generation !== generation)
    return false;
  if (feed.position < previousPosition)
    return false;
  // A new join can hide earlier messages even without rebuilding the projection.
  if (previousPosition > 0 && rows[0]?.id !== feed.rows[0]?.id)
    return false;
  const latest = rows.at(-1);
  return latest !== undefined && latest.position > feed.position;
}

/** Keep colleague conversations separate from private assistant sessions. */
export function directConversations(rows: ChatConversation[]): ChatConversation[]
{
  const direct: ChatConversation[] = [];
  for (const row of rows) {
    if (row.mode === ConversationMode.Colleague || row.mode === ConversationMode.Group)
      direct.push(row);
  }
  return direct;
}

/** Remove a previous entry before adding the same participant once. */
function isDifferentParticipant(participantId: string, candidateId: string): boolean
{
  return candidateId !== participantId;
}

/** Apply a checked membership edit only to the conversation that supplied it. */
export function directConversationsAfterParticipantEvent(
  rows: ChatConversation[], conversationId: string, change: ParticipantChange,
): ChatConversation[]
{
  /** Remove an existing entry before adding the person once in the new order. */
  function updateConversation(conversation: ChatConversation): ChatConversation
  {
    if (conversation.conversationId !== conversationId
      || (conversation.mode !== ConversationMode.Group && conversation.mode !== ConversationMode.Colleague))
      return conversation;
    const keepParticipant = isDifferentParticipant.bind(null, change.participantId);
    const participantIds = conversation.participantIds.filter(keepParticipant);
    if (change.type === ParticipantEvent.Added)
      participantIds.push(change.participantId);
    return { ...conversation, participantIds };
  }
  return rows.map(updateConversation);
}

/** Find a saved conversation only among direct and group rows. */
export function directConversationById(
  rows: ChatConversation[], conversationId: string,
): ChatConversation | undefined
{
  for (const row of rows) {
    if ((row.mode === ConversationMode.Colleague || row.mode === ConversationMode.Group)
      && row.conversationId === conversationId)
      return row;
  }
  return undefined;
}

/** Allow the sender to continue a direct or group conversation. */
export function directConversationMode(conversation: ChatConversation | undefined)
  : DirectMode | undefined
{
  if (!conversation || conversation.mode === ConversationMode.Assistant)
    return undefined;
  return conversation.mode;
}

/** Stop waiting for a recorded message once it appears in the transcript. */
export function hasDirectMessage(rows: ChatRow[], messageId: string): boolean
{
  if (!messageId)
    return false;
  for (const row of rows) {
    if (row.id === messageId)
      return true;
  }
  return false;
}

/** Keep a draft with the saved conversation or its intended recipient. */
export function directDraftKey(conversationId: string, colleagueId: string | undefined): string
{
  if (conversationId)
    return `conversation:${conversationId}`;
  return `recipient:${colleagueId ?? ''}`;
}

/** Return a new list when a checked live row extends the transcript. */
export function appendDirectMessage(rows: ChatRow[], newRow: ChatRow): ChatRow[]
{
  return [...rows, newRow];
}
