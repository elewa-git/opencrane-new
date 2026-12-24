/** @file Identify saved conversations, list sections and access failures for the browser. */

import { chatListChangedSchema, type ChatConversation, type WelcomeListRow } from '@opencrane/protocol';

/** Identify who takes part before showing a saved conversation or sending to it. */
export const ConversationMode = {
  /** Address a single colleague. */
  Colleague: 'direct',
  /** Address the reviewed set of participants. */
  Group: 'group',
  /** Speak to the selected assistant. */
  Assistant: 'agent_session',
} as const;

/** Distinguish a closed conversation from one still accepting messages. */
export const ConversationStatus = {
  /** Server has confirmed that this chat can no longer receive messages. */
  Closed: 'closed',
} as const satisfies Record<string, ChatConversation['status']>;

/** A page can include an earlier welcome alongside ordinary conversations. */
export type ConversationListRow = ChatConversation | WelcomeListRow;

/** Use the same list sections for the page and a saved link lookup. */
export type ConversationSection = 'recent' | 'archived';

/** Read one page using the browser request or a controlled response in a test. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** Distinguish a lost permission from a stale list or an unreadable reply. */
export const ConversationReadFailure = {
  /** Clear protected rows as soon as Server refuses the request. */
  AccessChanged: 'access_changed',
  /** Discard the old cursors and start again with the latest page. */
  ListChanged: chatListChangedSchema.shape.status.value,
  /** Keep the last confirmed page when the next one could not be read. */
  Unavailable: 'unavailable',
} as const;
