/** @file Keep an unsent chat command ready to check or repeat with the same id. */

import type { SessionExecutionMode } from '../session-mode.types';

/** Keep a message and the options its sender selected together while awaiting a receipt. */
export interface PendingChatMessage
{
  /** Keep the same message id when checking for a lost reply. */
  id: string;
  /** Identify the conversation addressed by the request. */
  conversationId: string;
  /** Keep the exact text submitted. */
  text: string;
  /** Attach only files the sender included. */
  attachmentIds?: string[];
  /** Request a turn without memory when the sender selected it. */
  executionMode?: typeof SessionExecutionMode.memory_free;
  /** Apply a personal plan only when the sender asked to use it. */
  useChatGptPlan?: true;
  /** Identify the plan offer that the sender accepted. */
  chatGptPlanOfferId?: string;
}
