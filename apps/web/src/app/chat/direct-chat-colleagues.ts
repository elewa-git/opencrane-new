import { signal } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol';
import {
  RecipientSearchState, type Colleague,
} from '../../../state/conversations/recipient-picker.types';
import { searchColleagues } from '../../../state/conversations/direct/chat-api';
import {
  directColleagueById, mergeDirectColleagues, otherParticipant,
} from '../../../state/conversations/direct/colleague-lookup';

/** Keep colleague search results with the open chat and discard them after access ends. */
export class DirectChatColleagues
{
  /** Tell the picker when a new query can replace the previous results. */
  readonly state = signal<RecipientSearchState>(RecipientSearchState.Loading);
  /** Retain names used in existing conversations until the chat is cleared. */
  readonly known = signal<Colleague[]>([]);
  /** Offer only the current search results for a new conversation. */
  readonly rows = signal<Colleague[]>([]);
  private request: AbortController | undefined;
  private readonly readAllowed: () => boolean;
  private readonly accessChanged: () => void;

  /** Check current page access and report a refused lookup to direct chat. */
  constructor(
    readAllowed: () => boolean,
    accessChanged: () => void,
  )
  {
    this.readAllowed = readAllowed;
    this.accessChanged = accessChanged;
  }

  /** Let only the latest search update the open picker or report access loss. */
  async load(query: string): Promise<void>
  {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.state.set(RecipientSearchState.Loading);
    this.rows.set([]);
    const result = await searchColleagues(query, request.signal);
    if (request.signal.aborted || this.request !== request || !this.readAllowed())
      return;
    if (result.kind === 'ok')
    {
      this.rows.set(result.value.rows);
      this.known.set(mergeDirectColleagues(this.known(), result.value.rows));
      this.state.set(RecipientSearchState.Ready);
      return;
    }
    this.state.set(RecipientSearchState.Failed);
    if (result.kind === 'access_changed')
      this.accessChanged();
  }

  /** Recover a direct recipient by ID even when the display name is missing. */
  forConversation(conversation: ChatConversation, memberId: string): Colleague | undefined
  {
    if (conversation.mode !== 'direct')
      return undefined;
    const otherId = otherParticipant(conversation.participantIds, memberId);
    if (!otherId)
      return undefined;
    const colleague = directColleagueById(this.known(), otherId);
    return colleague ?? { memberId: otherId, displayName: null };
  }

  /** Stop the current search and forget every name after the chat closes. */
  clear(): void
  {
    this.request?.abort();
    this.request = undefined;
    this.rows.set([]);
    this.known.set([]);
    this.state.set(RecipientSearchState.Idle);
  }
}
