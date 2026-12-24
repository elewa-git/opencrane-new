/** @file Distinguish ownership replies that permit a fresh review from lost access. */

import type {
  OwnershipChange, OwnershipCommand, OwnershipOwner,
} from '@opencrane/protocol-people-ownership/types';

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
