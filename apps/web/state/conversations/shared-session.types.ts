import { chatChangeSchema, sharedStateKindSchema } from '@opencrane/protocol';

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
  readonly assistantId: string;
  readonly conversationId: string;
  readonly commandId: string;
  readonly payingGroupId: string;
  readonly stage: typeof SessionStage[keyof typeof SessionStage];
}

/** Leave browser focus and navigation to the screen. */
export interface SharedSessionControls
{
  focusHeading(): void;
  focusPendingStatus(): void;
  openSession(conversationId: string): void;
}
