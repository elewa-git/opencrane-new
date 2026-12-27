/** @file Keep the selected assistant, payer and creation command together through a retry. */

import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import { sharedStateKindSchema } from '@opencrane/protocol-status';

/** Keep the last confirmed step of one attempt to start a session. */
export const SessionStage = {
  /** The creation request is still in flight. */
  Sending: 'sending',
  /** Server confirmed the append. Do not offer to send it again. */
  Recorded: 'recorded',
  /** Only a status lookup is in flight. */
  Checking: sharedStateKindSchema.enum.checking,
  /** Wait for both content and access to reflect the new conversation. */
  Applying: chatChangeSchema.shape.projection.shape.content.enum.applying,
  /** A missing or invalid receipt leaves the outcome uncertain. */
  Unconfirmed: sharedStateKindSchema.enum.unknown,
} as const;

/** Never change the identities or payer while checking or retrying a request. */
export interface PendingSession
{
  /** Remember the shared assistant selected by the member. */
  readonly assistantId: string;
  /** Keep this conversation id even when the first reply was lost. */
  readonly conversationId: string;
  /** Ask about the same creation command on a retry. */
  readonly commandId: string;
  /** Require the payer the member reviewed. */
  readonly payingGroupId: string;
  /** Choose whether to check the result, wait or resend. */
  readonly stage: typeof SessionStage[keyof typeof SessionStage];
}

/** Leave browser focus and navigation to the screen. */
export interface SharedSessionControls
{
  /** Move focus off an unavailable choice before trying another read. */
  focusHeading(): void;
  /** Announce the result or the next available check. */
  focusPendingStatus(): void;
  /** Open a recorded conversation only after the member has access. */
  openSession(conversationId: string): void;
}
