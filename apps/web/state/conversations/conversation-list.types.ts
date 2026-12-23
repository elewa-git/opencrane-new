import { chatListChangedSchema, type ChatConversation, type WelcomeListRow } from '@opencrane/protocol';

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
