import type { ChatConversation, WelcomeListRow } from '@opencrane/protocol';

/** A page can include an earlier welcome alongside ordinary conversations. */
export type ConversationListRow = ChatConversation | WelcomeListRow;

/** Use the same list sections for the page and a saved link lookup. */
export type ConversationSection = 'recent' | 'archived';

/** Read one page using the browser request or a controlled response in a test. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
