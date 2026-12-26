/** @file Describe the exact text, audience and request ids used throughout a direct chat send. */

import type { WritableSignal } from '@angular/core';
import type { Colleague, ReviewedSnapshot } from '../recipients/recipient-picker.types';
import { ChangeState, DirectResult, type DirectMode } from '../requests/chat-api.types';

/** Identify the part of a send that still needs a receipt. */
export const SendPhase = {
  /** Wait for the new conversation to exist. */
  Creating: 'creating',
  /** Wait until the new conversation allows messages. */
  Access: 'access',
  /** Check whether the message was recorded. */
  Posting: 'sending',
} as const;

/** Keep the current step when a reply is lost. */
export type SendPhase = typeof SendPhase[keyof typeof SendPhase];

/** Tell the composer whether the current send is settled or still needs checking. */
export const SendState = {
  /** The member can prepare another message. */
  Idle: 'idle',
  /** Wait for the current request. */
  Applying: ChangeState.Applying,
  /** Offer a status check before another submission. */
  Unconfirmed: ChangeState.Unconfirmed,
  /** Explain a refusal that needs a change before sending. */
  Failed: 'failed',
} as const;

/** Show one current outcome in the composer. */
export type SendState = typeof SendState[keyof typeof SendState];

/** Keep the request identity and original audience until the member has an outcome. */
export type PendingChange = {
  /** Keep creation, applying access and posting the first message distinct. */
  phase: SendPhase;
  /** Offer the next step according to what the server has confirmed. */
  state: ChangeState;
  /** Prevent overlapping status checks for this request. */
  checking: boolean;
  /** Explain why the sender is still waiting for a usable reply. */
  issue?: typeof DirectResult.Unavailable | typeof DirectResult.Applying;
  /** Check the original command without creating a new one. */
  commandId: string;
  /** Send the original message id after the conversation becomes available. */
  messageId: string;
  /** Keep the conversation fixed throughout recovery. */
  conversationId: string;
  /** Keep the exact message that the member chose to send. */
  text: string;
  /** Name the other person when creating a conversation with one colleague. */
  colleagueId: string;
  /** Keep the reviewed group audience across a status check. */
  participantIds?: string[];
  /** Identify the organisation group used to prepare the audience. */
  groupId?: string;
  /** Require the group membership to match the review. */
  groupSnapshotPosition?: number;
};

/** Let the sender update only the current draft, status and visit. */
export type DirectSendScreen = {
  /** Clear confirmed text only when it still belongs to this visit. */
  draft: WritableSignal<string>;
  /** Tell the member about progress or a refusal. */
  status: WritableSignal<string>;
  /** Stop waiting on requests when this visit ends. */
  signal: AbortSignal;
  /** Select the new conversation after creation succeeds. */
  created(conversationId: string): void;
  /** Refresh the visible history after a saved message. */
  confirmed(conversationId: string): Promise<void>;
  /** Clear protected content when the member loses access. */
  accessChanged(): void;
};

/** Bind the text to the people and optional group snapshot reviewed before sending. */
export type RecipientSend = {
  /** Prevent a second send while the current one is active. */
  busy: boolean;
  /** Allow sending only after the selected conversation is ready. */
  ready: boolean;
  /** Keep the other colleague for a conversation between two people. */
  recipient: Colleague | undefined;
  /** Identify the intended recipients of a group message. */
  people: Colleague[];
  /** Require the member to confirm a large audience before sending. */
  audienceReviewed: boolean;
  /** Keep the reviewed organisation group and its membership position. */
  snapshot: ReviewedSnapshot | undefined;
  /** Identify the sender for this visit. */
  memberId: string;
  /** Identify the destination selected for this send. */
  conversationId: string;
  /** Skip creation when the member selected a saved chat. */
  isExisting: boolean;
  /** Distinguish a saved group from a conversation with one colleague. */
  existingMode?: DirectMode;
  /** Submit only the text the member confirmed. */
  text: string;
};
