/** @file Describe access, welcome progress and archive choices for a single conversation. */
import type { ChatContext } from '@opencrane/protocol';

/** Distinguish reading a list row from saving or checking an archive choice. */
export type ArchiveState = 'loading' | 'ready' | 'saving' | 'unknown' | 'changed' | 'unavailable';

/** Choose between setup, answering the saved question and viewing completion. */
export type WelcomeState = 'loading' | 'checking_chat' | 'chat_setup' | 'start' | 'survey' | 'persona'
  | 'active' | 'saving' | 'unknown' | 'pending' | 'completed' | 'changed' | 'unavailable'
  | 'signed_out' | 'refused';

/** Record why the store requested the latest welcome. */
export type WelcomeRead = 'entry' | 'continue' | 'changed';

/** Use the checked chat context to choose between continuing and showing setup help. */
export type ChatReadiness =
  | {
    /** The welcome conversation is available. */
    kind: 'ready';
    /** Offer the first personal chat only when that permission is confirmed. */
    firstChatReady: boolean;
  }
  | {
    /** Show setup help before offering a conversation. */
    kind: 'blocked';
    /** Explain what prevents access to personal chat. */
    issue: NonNullable<ChatContext['personalChatIssue']>;
    /** Use the checked role to choose which setup actions to offer. */
    role?: ChatContext['role'];
  };
