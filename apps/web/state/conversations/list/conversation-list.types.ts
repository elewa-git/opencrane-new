/** @file Identify saved conversations, list sections and access failures for the browser. */

import {
  chatListChangedSchema, welcomeListRowSchema, type ChatConversation, type WelcomeListRow,
} from '@opencrane/protocol';
import {
  assistantKindSchema,
  conversationModeSchema,
  conversationStatusSchema,
} from '@opencrane/protocol-conversations/modes';

/** Distinguish a member’s own assistant from one paid for by a group. */
export const AssistantKind = assistantKindSchema.enum;

/** Identify who takes part before showing a saved conversation or sending to it. */
export const ConversationMode = conversationModeSchema.enum;

/** Distinguish a closed conversation from one still accepting messages. */
export const ConversationStatus = {
  /** Server has confirmed that this conversation is open. */
  Open: conversationStatusSchema.enum.Open,
  /** Server has confirmed that this chat can no longer receive messages. */
  Closed: conversationStatusSchema.enum.Closed,
} as const satisfies Record<string, ChatConversation['status']>;

/** Recognise a saved welcome conversation before reading its welcome identifier or route. */
export const welcomeRowKind = welcomeListRowSchema.shape.kind.value;

/** A page can include an earlier welcome alongside ordinary conversations. */
export type ConversationListRow = ChatConversation | WelcomeListRow;

/** Use the same list sections for the page and a saved link lookup. */
export const ConversationSection = {
  /** Show the member’s active list. */
  Recent: 'recent',
  /** Show the conversations this member has put away. */
  Archived: 'archived',
} as const;

/** Restrict saved conversation links to the sections Server can return. */
export type ConversationSection = typeof ConversationSection[keyof typeof ConversationSection];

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

/** Distinguish an invalid link from a read that the member can retry. */
export const SessionLookup = {
  /** The member can open this assistant session. */
  Found: 'found',
  /** The conversation is absent or belongs to a different kind of chat. */
  Missing: 'missing',
  /** The member can no longer see this conversation. */
  Denied: 'denied',
  /** The browser could not check the link. */
  Unavailable: ConversationReadFailure.Unavailable,
  /** The list changed before the lookup finished. */
  Changed: 'changed',
} as const;

/** Include the linked conversation only after confirming it belongs to an assistant. */
export type AgentResume =
  | {
      /** Open this conversation with its saved assistant and payer. */
      kind: typeof SessionLookup.Found;
      /** Use the checked row from the session list or saved link. */
      row: ChatConversation;
    }
  | {
      /** Show a missing link without treating it as a permission failure. */
      kind: typeof SessionLookup.Missing;
    }
  | {
      /** Remove protected information because the session is no longer accessible. */
      kind: typeof SessionLookup.Denied;
    }
  | {
      /** Offer to check the saved link again. */
      kind: typeof SessionLookup.Unavailable;
    }
  | {
      /** Ask for the current list when paging did not give a stable result. */
      kind: typeof SessionLookup.Changed;
    };
