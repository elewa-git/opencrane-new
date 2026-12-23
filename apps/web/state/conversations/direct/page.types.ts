import type { Signal, WritableSignal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol';
import { DirectResult } from './chat-api.types';

/** Describe one list or transcript read independently of page access. */
export const ReadState = {
  /** No conversation has been selected or the visit ended. */
  Idle: 'idle',
  /** Wait for the current request to finish. */
  Loading: 'loading',
  /** Show the latest accepted rows. */
  Ready: 'ready',
  /** Offer a retry without hiding an earlier successful read. */
  Failed: 'failed',
} as const;

/** Restrict each list and transcript read to the states the screen can show. */
export type ReadState = typeof ReadState[keyof typeof ReadState];

/** Track page access separately from the last successful read. */
export const PageState = {
  /** Load the signed-in member and their first list. */
  Loading: ReadState.Loading,
  /** Allow the member to open chats and send messages. */
  Ready: ReadState.Ready,
  /** Allow a fresh attempt after the initial load failed. */
  Failed: ReadState.Failed,
  /** The address no longer points to a visible conversation. */
  NotFound: DirectResult.NotFound,
  /** Discard protected details and ignore outstanding replies. */
  AccessChanged: DirectResult.AccessChanged,
} as const;

/** Restrict the visit to one state at a time. */
export type PageState = typeof PageState[keyof typeof PageState];

/** Let the screen handle the address, focus, scrolling and announcements. */
export interface DirectPageView
{
  /** Read the requested chat once the member and directory are available. */
  requestedId: () => string;
  /** Reflect the member's selection in the address. */
  showConversation: (conversationId: string) => void;
  /** Check the current focus before the refresh button disappears. */
  rememberRefreshFocus: () => void;
  /** Return focus only after accepting the updated list. */
  focusAfterRefresh: () => void;
  /** Move focus after Angular has rendered the composer. */
  focusComposer: () => void;
  /** Drop the previous chat's pending focus and scroll requests. */
  clearFocus: () => void;
  /** Announce lost access after clearing protected data. */
  focusAccess: () => void;
  /** Forget the button that opened a child review. */
  clearChildOpener: () => void;
  /** Follow the latest row when switching chats. */
  resetFollowing: () => void;
  /** Scroll after a change only if the member was already at the end. */
  followMessages: () => void;
  /** Describe a new message using the names currently visible to this member. */
  messageNotice: (row: ChatRow) => string | undefined;
}

/** Keep the saved transcript tied to the selection and sender for this visit. */
export interface DirectHistoryControls
{
  /** Check the active chat after each reply. */
  selectedConversationId: Signal<string>;
  /** Stop accepting results after navigation or a refusal. */
  canReadPage: () => boolean;
  /** Clear the entire visit when Server refuses a transcript. */
  accessChanged: () => void;
  /** Keep a receipt visible until its saved row appears. */
  recordedMessage: WritableSignal<string>;
  /** Let the page decide whether a read can replace a pending announcement. */
  announceRead: (message: string) => void;
  /** Follow new messages only when the reader wants to stay at the end. */
  followMessages: () => void;
  /** Connect only after the first saved history has supplied a position. */
  connect: (conversationId: string) => void;
}
