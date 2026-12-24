/** @file Describe the session values used to check the personal assistant and plan. */

import type { Signal, WritableSignal } from '@angular/core';
import type { ChatContext, ChatConversation, MemoryAdmission } from '@opencrane/protocol';
import type { SessionDraftsStore } from '../drafts/session-drafts.store';
import type { Turn } from '../turns/chat-state.types';

/** Apply the checked assignment to the session that requested it. */
export interface AssignmentState
{
  /** Replace the member id only after checking the account. */
  memberId: WritableSignal<string>;
  /** Keep the display name with the active identity. */
  displayName: WritableSignal<string>;
  /** Identify replies from a previous visit to this conversation. */
  currentRevision(): number;
  /** Remove sensitive data immediately when access ends. */
  clearAfterAccessChange(): void;
  /** Use the assistant assigned to this member, if one exists. */
  assistantId: WritableSignal<string | null>;
  /** Use the role from the latest checked chat context. */
  role: WritableSignal<ChatContext['role']>;
  /** Control whether the member can configure personal connections. */
  personalConnections: WritableSignal<boolean>;
  /** Keep the active policy for including Memory in a reply. */
  memoryAdmission: WritableSignal<MemoryAdmission>;
  /** Check the selected conversation before applying delayed setup. */
  selected: WritableSignal<string>;
  /** Resolve the current assistant and its payer. */
  selectedConversation: Signal<ChatConversation | undefined>;
  /** Keep a queued send on its original payment choice. */
  queued: Signal<boolean>;
  /** Check whether the trial turn has finished. */
  turns: Signal<Turn[]>;
  /** Keep the payment choice with each unsent draft. */
  drafts: SessionDraftsStore;
}
