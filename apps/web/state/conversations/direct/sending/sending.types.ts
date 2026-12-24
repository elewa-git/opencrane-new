/** @file Describe the exact text, audience and request ids used throughout a direct chat send. */

import type { WritableSignal } from '@angular/core';
import type { Colleague, ReviewedSnapshot } from '../../recipient-picker.types';

/** Tell the composer whether the current send is settled or still needs checking. */
export type SendState = 'idle' | 'applying' | 'unknown' | 'failed';
/** Keep the request identity and original audience until the member has an outcome. */
export type PendingChange = {
  /** Keep creation, applying access and posting the first message distinct. */
  phase: 'creating' | 'access' | 'sending';
  /** Offer the next step according to what the server has confirmed. */
  state: 'applying' | 'unknown' | 'not_found';
  /** Prevent overlapping status checks for this request. */
  checking: boolean;
  /** Explain why the sender is still waiting for a usable reply. */
  issue?: 'unavailable' | 'access_applying';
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
  existingMode?: 'direct' | 'group';
  /** Submit only the text the member confirmed. */
  text: string;
};
