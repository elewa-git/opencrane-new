/** @file Keep saved assistant sessions and the result of opening a linked conversation together. */

import { computed, signal, type Signal } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';

import {
  displayAgentSessions, includeRequestedConversation, isTeamConversation,
  sessionById, updateSessionSummaries,
} from '../conversations-data';
import type { Turn } from '../turns/chat-state.types';

/** Keep a failed read separate from a missing link so the workspace offers the right recovery. */
export class SessionListStore
{
  private readonly selected: Signal<string>;
  private readonly rows = signal<ChatConversation[]>([]);
  private readonly loading = signal(true);
  private readonly unavailable = signal(false);
  private readonly loaded = signal(false);
  private readonly more = signal(false);
  private readonly missingLink = signal(false);
  private readonly failedLink = signal(false);

  /** Offer the visible sessions and any additional conversation opened from a saved link. */
  readonly conversations = this.rows.asReadonly();
  /** Follow the checked row when the current id or list changes. */
  readonly selectedConversation = computed(this.currentRow.bind(this));
  /** Use a group payer only for a team assistant. */
  readonly teamSession = computed(this.currentSessionIsShared.bind(this));
  /** Keep the navigation list busy until the corresponding request completes. */
  readonly railLoading = this.loading.asReadonly();
  /** Allow a fresh load after a failure that left no selected conversation. */
  readonly railUnavailable = this.unavailable.asReadonly();
  /** Let the member open a draft only after the initial list has been checked. */
  readonly sessionListLoaded = this.loaded.asReadonly();
  /** Tell the browser when the server has more sessions than the visible page. */
  readonly listHasMore = this.more.asReadonly();
  /** Explain that the linked conversation is missing. */
  readonly requestedUnavailable = this.missingLink.asReadonly();
  /** Ask the member to retry when a link could not be checked. */
  readonly requestedLookupFailed = this.failedLink.asReadonly();

  /** Read the selected id without taking control of navigation. */
  constructor(selected: Signal<string>)
  {
    this.selected = selected;
  }

  /** Read the assistant, payer and access details for the selected draft. */
  private currentRow(): ChatConversation | undefined
  {
    return sessionById(this.conversations(), this.selected());
  }

  /** Keep a new personal draft separate from earlier shared sessions. */
  private currentSessionIsShared(): boolean
  {
    return isTeamConversation(this.selectedConversation());
  }

  /** Cancel any previous retry countdown when a new request starts. */
  beginRead(): void
  {
    this.loading.set(true);
    this.unavailable.set(false);
  }

  /** Complete the list request independently of loading the selected transcript. */
  finishRead(): void
  {
    this.loading.set(false);
  }

  /** Retry the list only if the failed request left an authorised member without a session. */
  failedRead(denied: boolean, selected: string): void
  {
    this.unavailable.set(!denied && !selected && !this.requestedLookupFailed());
  }

  /** Display the checked page and remember if more conversations are available. */
  acceptPage(rows: ChatConversation[], more: boolean): void
  {
    this.more.set(more);
    this.showSessions(displayAgentSessions(rows));
    this.loaded.set(true);
  }

  /** Replace session summaries without changing the pagination or link state. */
  showSessions(sessions: ChatConversation[]): void
  {
    this.rows.set(sessions);
  }

  /** Refresh titles and statuses only after the transcript has accepted the new rows. */
  updateSummaries(id: string, rows: ChatRow[], turns: Turn[]): void
  {
    const sessions = updateSessionSummaries(this.conversations(), id, rows, turns);
    this.showSessions(sessions);
  }

  /** Include an authorised conversation that was outside the first page. */
  includeLinked(conversation: ChatConversation): void
  {
    const sessions = includeRequestedConversation(this.conversations(), conversation);
    this.showSessions(sessions);
    this.clearLink();
  }

  /** Offer a retry without showing a saved title as a confirmed conversation. */
  lookupFailed(): void
  {
    this.failedLink.set(true);
  }

  /** Explain a confirmed miss without retrying it as a network failure. */
  linkMissing(): void
  {
    this.missingLink.set(true);
  }

  /** Discard the previous link outcome before another selection. */
  clearLink(): void
  {
    this.missingLink.set(false);
    this.failedLink.set(false);
  }

  /** Drop all visible titles and page details as soon as access ends. */
  clear(): void
  {
    this.rows.set([]);
    this.more.set(false);
    this.loaded.set(false);
  }

  /** Stop the list retry when this browser visit can no longer read a chat. */
  endRead(): void
  {
    this.loading.set(false);
    this.unavailable.set(false);
  }
}
