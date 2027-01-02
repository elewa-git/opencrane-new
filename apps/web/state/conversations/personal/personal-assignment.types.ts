/** @file Describe the session values used to check the personal assistant and plan. */

import type { Signal } from '@angular/core';
import { chatGptPlanRefusalSchema } from '@opencrane/protocol-models-chatgpt/plan';
import { memoryAdmissionSchema } from '@opencrane/protocol-chat-context';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { SessionDraftsStore } from '../drafts/session-drafts.store';
import type { Turn } from '../turns/chat-state.types';

/** Explain a refusal using the same reason checked by the browser's plan validator. */
export const PersonalPlanRefusal = chatGptPlanRefusalSchema.shape.reason.enum;

/** Show the private memory restriction when the chat context reports this admission state. */
export const memoryAdmissionDisabled = memoryAdmissionSchema.shape.state.value;

/** Apply the checked assignment to the session that requested it. */
export interface AssignmentState
{
  /** Identify replies from a previous visit to this conversation. */
  currentRevision(): number;
  /** Remove sensitive data immediately when access ends. */
  clearAfterAccessChange(): void;
  /** Check the selected conversation before applying delayed setup. */
  selected: Signal<string>;
  /** Resolve the current assistant and its payer. */
  selectedConversation: Signal<ChatConversation | undefined>;
  /** Keep a queued send on its original payment choice. */
  queued: Signal<boolean>;
  /** Check whether the trial turn has finished. */
  turns: Signal<Turn[]>;
  /** Keep the payment choice with each unsent draft. */
  drafts: SessionDraftsStore;
}
