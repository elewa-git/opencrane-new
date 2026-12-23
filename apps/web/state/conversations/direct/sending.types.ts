import type { WritableSignal } from '@angular/core';
import type { Colleague, ReviewedSnapshot } from '../recipient-picker.types';

/** Tell the composer whether the current send is settled or still needs checking. */
export type SendState = 'idle' | 'applying' | 'unknown' | 'failed';
/** Keep the request identity and original audience until the member has an outcome. */
export type PendingChange = {
  phase: 'creating' | 'access' | 'sending';
  state: 'applying' | 'unknown' | 'not_found';
  checking: boolean;
  issue?: 'unavailable' | 'access_applying';
  commandId: string;
  messageId: string;
  conversationId: string;
  text: string;
  colleagueId: string;
  participantIds?: string[];
  groupId?: string;
  groupSnapshotPosition?: number;
};

/** Let the sender update only the current draft, status and visit. */
export type DirectSendScreen = {
  draft: WritableSignal<string>;
  status: WritableSignal<string>;
  signal: AbortSignal;
  created(conversationId: string): void;
  confirmed(conversationId: string): Promise<void>;
  accessChanged(): void;
};

/** Bind the text to the people and optional group snapshot reviewed before sending. */
export type RecipientSend = {
  busy: boolean;
  ready: boolean;
  recipient: Colleague | undefined;
  people: Colleague[];
  audienceReviewed: boolean;
  snapshot: ReviewedSnapshot | undefined;
  memberId: string;
  conversationId: string;
  isExisting: boolean;
  existingMode?: 'direct' | 'group';
  text: string;
};
