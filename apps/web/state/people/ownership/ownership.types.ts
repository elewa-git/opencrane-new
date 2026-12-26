/** @file Distinguish ownership replies that permit a fresh review from lost access. */

import { OwnershipAction, ownershipResponseSchema } from '@opencrane/protocol-people-ownership';
import type {
  OwnershipChange, OwnershipCommand, OwnershipOwner,
} from '@opencrane/protocol-people-ownership/types';

import type { ScreenState } from '../../connection/reads/read-state.types';

/** An empty owner list still counts as a successful read. */
export type OwnerListState = Exclude<ScreenState, typeof ScreenState.Missing>;

/** Announce a successful retry when focus returns to the owner list. */
export const ownersLoaded = 'Owners loaded';

/** Keep focus changes and wording in the ownership screen. */
export type OwnershipView = {
  /** Stop returning focus to a control that is no longer available. */
  forgetOpener: () => void;
  /** Return to the owner list when a review ends. */
  focusOwnersHeading: () => void;
  /** Return to the control that starts another appointment. */
  focusAppointmentButton: () => void;
  /** Announce the new review when its dialog appears. */
  focusDialogTitle: () => void;
  /** Check whether a change would move focus away from the active button. */
  buttonHasFocus: () => boolean;
  /** Name the new owner using the confirmed change and the latest list. */
  transferSuccessMessage: (change: OwnershipChange | undefined, owners: OwnershipOwner[]) => string;
};

/** Keep a refused change distinct from a failed status read. */
export const OwnershipResult = {
  /** The list or the saved change passed its checks. */
  Ok: 'ok',
  /** Discard protected details when the session or read access ends. */
  AccessChanged: 'access_changed',
  /** Check whether a particular appointment or the whole page was refused. */
  Refused: 'refused',
  /** Review the proposed change before sending again. */
  Invalid: 'invalid',
  /** Refresh the owner list before another change. */
  Conflict: 'conflict',
  /** Keep at least one owner in the organisation. */
  LastOwner: 'last_owner',
  /** A missing status can still be followed by a late receipt. */
  NotFound: 'not_found',
  /** Do not assume a lost receipt means the request failed. */
  Unavailable: 'unavailable',
} as const;

/** Name the cases where the service supplied no usable result. */
export type OwnershipFailure = Exclude<
  typeof OwnershipResult[keyof typeof OwnershipResult], typeof OwnershipResult.Ok
>;

/** Expose the checked value only after success and keep the reason on refusal. */
export type OwnershipOutcome<T> =
  {
    /** This ownership reply passed the contract checks. */
    kind: typeof OwnershipResult.Ok;
    /** Supply the checked list or change receipt. */
    value: T
  }
  | {
    /** Indicate whether the caller may retry or needs a fresh review. */
    kind: OwnershipFailure;
    /** Retain an explanation when the service supplies one. */
    reason?: string
  };

/** Read the role checked by the same contract that supplies the owner list. */
export const OwnershipRole = ownershipResponseSchema.shape.viewer.shape.role.enum;

/** Open a review only for the action the owner has selected. */
export const OwnershipReview = {
  /** Ask which active member to appoint. */
  EnterSuccessor: 'transfer_entry',
  /** Show the proposed successor before sending the appointment. */
  ConfirmSuccessor: 'transfer_review',
  /** Explain what happens if the current owner steps down. */
  StepDown: OwnershipAction.StepDown,
} as const;

/** Use no review when the dialog is closed. */
export type OwnershipReview = typeof OwnershipReview[keyof typeof OwnershipReview];

/** Keep submission progress distinct from the outcome of reading the owner list. */
export const OwnershipStatus = {
  /** No change needs attention. */
  None: 'none',
  /** The change was saved and the latest permissions may still be pending. */
  Applying: 'applying',
  /** Look up the original command before considering another change. */
  Unconfirmed: 'unknown',
  /** The receipt matches the current owners. */
  Confirmed: 'confirmed',
  /** Ask the owner to review a more recent list. */
  Conflict: OwnershipResult.Conflict,
  /** Require another owner before a step-down. */
  LastOwner: OwnershipResult.LastOwner,
  /** Explain why this request was refused. */
  Refused: OwnershipResult.Refused,
} as const;

/** Select the message and recovery controls for the pending command. */
export type OwnershipStatus = typeof OwnershipStatus[keyof typeof OwnershipStatus];

/** Recognise refusal reasons that change the guidance shown to the owner. */
export const OwnershipRefusal = {
  /** Refresh the list when a different command already appointed this member. */
  AlreadyOwner: 'already_owner',
  /** Review the change again when its reference belongs to another request. */
  CommandAlreadyUsed: 'command_id_reused',
  /** Clear protected details after a permission change. */
  AccessChanged: OwnershipResult.AccessChanged,
  /** Clear the list if the caller lacks either permitted role. */
  ReadForbidden: 'owner_or_admin_required',
  /** Stop showing owners after the caller leaves the organisation. */
  InactiveMember: 'active_membership_required',
  /** Let the owner correct an inactive successor. */
  InactiveSuccessor: 'active_successor_required',
  /** Check the viewer's role again before offering another change. */
  OwnerRequired: 'owner_required',
} as const;

/** Keep the command and reviewed sequence until the service confirms the change. */
export type PendingOwnershipChange = {
  /** Look up this command after a lost reply. */
  commandId: string;
  /** Distinguish an appointment from a step-down. */
  action: OwnershipCommand['action'];
  /** Supply the active member selected for an appointment. */
  successorId: string | undefined;
  /** Submit against the list the caller reviewed. */
  expectedSequence: number;
  /** Distinguish an accepted request from one with no confirmed result yet. */
  receiptSeen: boolean;
};
