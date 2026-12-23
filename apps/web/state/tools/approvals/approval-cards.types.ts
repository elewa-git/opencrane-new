import type { OutputEmitterRef, Signal } from '@angular/core';
import {
  approvalDecisionSchema, sharedStateKindSchema,
  type ApprovalCard, type PersonalToolPermission,
} from '@opencrane/protocol';

/** The card offers a single decision. A retry requires the separate recovery flow. */
export const Decision = approvalDecisionSchema.shape.decision.exclude(['retry']).enum;
export type Decision = typeof Decision[keyof typeof Decision];

/** The person can save a lasting allow or block rule while deciding this request. */
export type LastingChoice = Exclude<PersonalToolPermission['mode'], 'ask' | null>;

/** Track the browser's last action independently of the saved approval. */
export const ApprovalStatus = {
  /** Keep a second click from sending the same decision. */
  Submitting: 'submitting',
  /** Show the receipt while waiting for the updated card. */
  Recorded: 'recorded',
  /** The requester needs to sign in again before approving. */
  StepUp: 'step_up',
  /** The reply was lost or invalid. Only a status check may unlock the card. */
  Unconfirmed: sharedStateKindSchema.enum.unknown,
  /** Server refused the command and the requester can try again. */
  NotRecorded: 'not_recorded',
  /** This viewer can no longer decide. */
  NotDecidable: 'not_decidable',
  /** Refresh the card before deciding whether another attempt is possible. */
  Conflict: 'conflict',
  /** A status check confirmed that the request is open. */
  StillOpen: 'still_open',
  /** A refresh after a conflict confirmed that the request is open. */
  ConflictStillOpen: 'conflict_still_open',
} as const;

/** Pair the local status with the original decision for this request. */
export interface LocalState
{
  kind: typeof ApprovalStatus[keyof typeof ApprovalStatus];
  decision: Decision;
}

/** Explain which action needs the cards so a poll cannot interrupt a manual check. */
export const ReadPurpose = {
  /** Refresh while the conversation remains open. */
  Poll: 'poll',
  /** Look up the result of a submitted decision. */
  Decision: 'decision',
  /** Let the viewer check a lost reply without repeating a decision. */
  Check: 'check',
} as const;

export type ApprovalReadPurpose = typeof ReadPurpose[keyof typeof ReadPurpose];

/** Identify a single read even when the viewer returns to the same conversation. */
export interface ApprovalRead
{
  conversationId: string;
  abortSignal: AbortSignal | undefined;
  purpose: ApprovalReadPurpose;
  checkingApprovalId: string | undefined;
}

/** Follow changes to the current visit and notify the workspace when a choice is due. */
export interface ApprovalConversation
{
  conversationId: Signal<string>;
  viewerId: Signal<string>;
  stoppedTurnIds: Signal<string[]>;
  waitingOnViewer: Pick<OutputEmitterRef<boolean>, 'emit'>;
}

/** Let the view format the same result for the card and the screen reader. */
export interface ApprovalMessages
{
  statusMessage(card: ApprovalCard): string;
  resultMessage(card: ApprovalCard): string;
  decisionAnnouncement(card: ApprovalCard | undefined): string;
}

/** Keep the browser's focus work in the view, including when a poll removes a card. */
export interface CardFocus
{
  focusedPendingCard(): boolean;
  requestTranscriptFocus(): void;
  focusIfTerminal(approvalId: string, fromDrawer: boolean): void;
  focusFoldedFocusedCard(oldCards: ApprovalCard[], newCards: ApprovalCard[]): void;
}

/** Keep the opener until focus has returned from the drawer. */
export interface ApprovalDrawerState
{
  approvalId: string;
  opener: HTMLElement;
  open: boolean;
  returnFocusTo?: HTMLElement;
}
