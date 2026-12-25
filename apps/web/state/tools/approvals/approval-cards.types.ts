/** @file Share approval choices and the evidence needed to revisit a pending tool request. */

import type { OutputEmitterRef, Signal } from '@angular/core';
import { sharedStateKindSchema } from '@opencrane/protocol-status';
import { personalToolChoiceSchema } from '@opencrane/protocol-tools-permissions';
import {
  approvalCardsSchema, approvalDecisionSchema,
} from '@opencrane/protocol-tools-approvals';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';

/** Identify the saved card state separately from local submission progress. */
export const CardState = approvalCardsSchema.element.shape.state.enum;

const choices = approvalDecisionSchema.shape.decision;

/** The card offers a single decision. A retry requires the separate recovery flow. */
export const Decision = choices.exclude([choices.enum.retry]).enum;
/** Describe a single decision made on the card. */
export type Decision = typeof Decision[keyof typeof Decision];

const modes = personalToolChoiceSchema.shape.mode.enum;

/** Offer a lasting rule only where the reviewed request allows the choice. */
export const LastingChoice = {
  /** Permit future calls only if the card allows saving that rule. */
  Allow: modes.allow,
  /** Block future calls to this tool on the selected personal connection. */
  Block: modes.block,
} as const;

/** Exclude the option to ask again from choices that change a future decision. */
export type LastingChoice = typeof LastingChoice[keyof typeof LastingChoice];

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
  /** Distinguish a pending submission from a confirmed or uncertain decision. */
  kind: typeof ApprovalStatus[keyof typeof ApprovalStatus];
  /** Keep the choice that produced this status. */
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

/** Choose the cancellation and refresh rules for this read. */
export type ApprovalReadPurpose = typeof ReadPurpose[keyof typeof ReadPurpose];

/** Identify a single read even when the viewer returns to the same conversation. */
export interface ApprovalRead
{
  /** Identify the conversation that owns these approval cards. */
  conversationId: string;
  /** Stop a read when the requester leaves the current conversation. */
  abortSignal: AbortSignal | undefined;
  /** Keep background updates separate from manual checks. */
  purpose: ApprovalReadPurpose;
  /** Refresh only this approval when the viewer asked to check one card. */
  checkingApprovalId: string | undefined;
}

/** Follow changes to the current visit and notify the workspace when a choice is due. */
export interface ApprovalConversation
{
  /** Identify the conversation that owns these approval cards. */
  conversationId: Signal<string>;
  /** Compare the viewer with the requester before offering a decision. */
  viewerId: Signal<string>;
  /** Exclude actions belonging to turns the viewer stopped. */
  stoppedTurnIds: Signal<string[]>;
  /** Tell the workspace when the viewer needs to make a decision. */
  waitingOnViewer: Pick<OutputEmitterRef<boolean>, 'emit'>;
}

/** Let the view format the same result for the card and the screen reader. */
export interface ApprovalMessages
{
  /** Describe the progress of an open request. */
  statusMessage(card: ApprovalCard): string;
  /** Report the latest recorded outcome. */
  resultMessage(card: ApprovalCard): string;
  /** Provide a short spoken update when a decision completes. */
  decisionAnnouncement(card: ApprovalCard | undefined): string;
}

/** Keep the browser's focus work in the view, including when a poll removes a card. */
export interface CardFocus
{
  /** Check whether a pending card currently holds keyboard focus. */
  focusedPendingCard(): boolean;
  /** Return focus to the conversation after a card disappears. */
  requestTranscriptFocus(): void;
  /** Move to the result when the current card no longer needs a decision. */
  focusIfTerminal(approvalId: string, fromDrawer: boolean): void;
  /** Follow a focused action when a fresh read replaces its card. */
  focusFoldedFocusedCard(oldCards: ApprovalCard[], newCards: ApprovalCard[]): void;
}

/** Keep the opener until focus has returned from the drawer. */
export interface ApprovalDrawerState
{
  /** Match a drawer to the approval whose details it shows. */
  approvalId: string;
  /** Remember the button that opened the drawer. */
  opener: HTMLElement;
  /** Keep the drawer visible until the person closes it. */
  open: boolean;
  /** Supply an alternative control if the opening button is replaced. */
  returnFocusTo?: HTMLElement;
}
