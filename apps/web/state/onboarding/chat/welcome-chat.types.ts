/** @file Describe access, welcome progress and archive choices for a single conversation. */
import type { ChatContext } from '@opencrane/protocol';
import type { WelcomeCommand } from '@opencrane/protocol-agents-welcome/types';
import { RequestState, SetupState } from '../onboarding.types';

/** Track the row while a member archives or restores a completed welcome. */
export const ArchiveState = {
  ...RequestState,
  /** Reload the row after another device has changed it. */
  Changed: 'changed',
} as const;

/** Restrict archive handling to the states of the list row. */
export type ArchiveState = typeof ArchiveState[keyof typeof ArchiveState];

/** Select setup help, the saved question or the completed welcome. */
export const WelcomeState = {
  ...SetupState,
  /** Check whether the member can use personal chat. */
  CheckingChat: 'checking_chat',
  /** Explain which change is needed before opening chat. */
  Setup: 'chat_setup',
  /** Offer the first welcome after all required checks. */
  Start: 'start',
  /** Ask for the missing survey answers. */
  Survey: 'survey',
  /** Require approval of the current persona. */
  Persona: 'persona',
  /** Show the saved question and let the member answer. */
  Active: 'active',
  /** Wait for Server to confirm completion. */
  Pending: 'pending',
  /** Keep the saved welcome available for reading. */
  Completed: 'completed',
  /** Show the latest saved record after a conflicting change. */
  Changed: 'changed',
} as const;

/** Describe one visit to the welcome page. */
export type WelcomeState = typeof WelcomeState[keyof typeof WelcomeState];

/** Record why the store needs the latest welcome. */
export const WelcomeRead = {
  /** Start a fresh visit and check access. */
  Entry: 'entry',
  /** Follow a submitted command without starting another visit. */
  Continue: 'continue',
  /** Ask the member to review a competing change. */
  Changed: 'changed',
} as const;

/** Distinguish a new visit from a refresh or a conflict. */
export type WelcomeRead = typeof WelcomeRead[keyof typeof WelcomeRead];

/** Use the assignment saved when this welcome began. */
export const WelcomeVariant = {
  /** Offer a question for the member’s personal assistant. */
  Assistant: 'assistant',
  /** Complete the welcome with the saved acknowledgement. */
  WithoutAssistant: 'no_assistant',
} as const;

/** Allow only the two welcome variants offered by Server. */
export type WelcomeVariant = typeof WelcomeVariant[keyof typeof WelcomeVariant];

/** Decide whether the welcome page can show an answer field. */
export const ChatAccess = {
  /** Continue to welcome with the checked personal chat details. */
  Ready: 'ready',
  /** Explain what still needs attention before personal chat is available. */
  Blocked: 'blocked',
} as const;

/** Check that the receipt confirms the operation sent for this question. */
export const WelcomeEvent = {
  /** Confirm that Server opened the welcome. */
  Started: 'onboarding.welcome_started',
  /** Confirm the answer before checking completion. */
  Answered: 'onboarding.welcome_answer_recorded',
} as const;

/** Keep the selected archive view when returning to conversations. */
export const ConversationListStore = {
  /** Return to the active list. */
  Recent: 'recent',
  /** Return to completed conversations the member archived. */
  Archived: 'archived',
} as const;

/** Use the checked chat context to choose between continuing and showing setup help. */
export type ChatReadiness =
  | {
    /** The welcome conversation is available. */
    kind: typeof ChatAccess.Ready;
    /** Offer the first personal chat only when that permission is confirmed. */
    firstChatReady: boolean;
  }
  | {
    /** Show setup help before offering a conversation. */
    kind: typeof ChatAccess.Blocked;
    /** Explain what prevents access to personal chat. */
    issue: NonNullable<ChatContext['personalChatIssue']>;
    /** Use the checked role to choose which setup actions to offer. */
    role?: ChatContext['role'];
  };

/** Retain just enough information to confirm the write without saving the private answer. */
export interface PendingWelcome
{
  /** Check the status of this command without sending the answer again. */
  commandId: WelcomeCommand['commandId'];
  /** Match the receipt to a start or an answer. */
  operation: WelcomeCommand['operation'];
}
