/** @file Keep colleagues already seen when a new page of search results arrives. */

import { signal } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { ConversationMode } from '../../list/conversation-list.types';
import { DirectResult } from '../requests/chat-api.types';
import { ReadState } from '../../read-state.types';
import type { Colleague } from '../recipients/recipient-picker.types';
import { searchColleagues } from '../requests/chat-api';
import {
  directColleagueById, mergeDirectColleagues, otherParticipant,
} from './colleague-lookup';

/** Keep colleague search results with the open chat and discard them after access ends. */
export class DirectChatColleaguesStore
{
  private readonly stateValue = signal<ReadState>(ReadState.Loading);
  private readonly knownValue = signal<Colleague[]>([]);
  private readonly rowsValue = signal<Colleague[]>([]);

  /** Tell the picker when a new query can replace the previous results. */
  readonly state = this.stateValue.asReadonly();
  /** Retain names used in existing conversations until the chat is cleared. */
  readonly known = this.knownValue.asReadonly();
  /** Offer only the current search results for a new conversation. */
  readonly rows = this.rowsValue.asReadonly();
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
    this.stateValue.set(ReadState.Loading);
    this.rowsValue.set([]);
    const result = await searchColleagues(query, request.signal);
    if (request.signal.aborted || this.request !== request || !this.readAllowed())
      return;
    if (result.kind === DirectResult.Ok)
    {
      this.rowsValue.set(result.value.rows);
      this.knownValue.set(mergeDirectColleagues(this.known(), result.value.rows));
      this.stateValue.set(ReadState.Ready);
      return;
    }
    this.stateValue.set(ReadState.Failed);
    if (result.kind === DirectResult.AccessChanged)
      this.accessChanged();
  }

  /** Recover a direct recipient by ID even when the display name is missing. */
  forConversation(conversation: ChatConversation, memberId: string): Colleague | undefined
  {
    if (conversation.mode !== ConversationMode.Colleague)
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
    this.rowsValue.set([]);
    this.knownValue.set([]);
    this.stateValue.set(ReadState.Idle);
  }
}
