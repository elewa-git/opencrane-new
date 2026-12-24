/** @file Relate each persona command to its progress and recovery actions. */
import { SetupState } from '../onboarding.types';
import { SetupAction } from '../requests/onboarding-command.types';

/** Choose the actions available for the current revision. */
export const ReviewState = {
  ...SetupState,
  /** Wait for the first draft based on the saved answers. */
  Generating: 'generating',
  /** Check creation by id before requesting a new version. */
  GenerationUnconfirmed: 'generation_unknown',
  /** Return to the survey for missing answers. */
  Absent: 'absent',
  /** Read the current version before offering approval. */
  Stale: 'stale',
  /** Show the saved approval and the next step. */
  Approved: 'approved',
  /** Edit the selected revision in a private draft. */
  Editing: 'editing',
  /** Keep unsaved text beside the newer version. */
  EditConflict: 'edit_conflict',
  /** Wait for a replacement revision. */
  SavingEdit: 'edit_saving',
  /** Check whether the replacement was saved. */
  EditUnconfirmed: 'edit_unknown',
  /** Show what the member will lose before restarting. */
  ReviewRestart: 'restart_review',
  /** Wait for confirmation that a new survey has begun. */
  Restarting: 'restarting',
  /** Check the restart without repeating it. */
  RestartUnconfirmed: 'restart_unknown',
  /** Link to the new survey. */
  Restarted: 'restarted',
  /** Skip persona creation when no assistant is assigned. */
  NoAssistant: 'no_assistant',
} as const;

/** Limit the review screen to known states. */
export type ReviewState = typeof ReviewState[keyof typeof ReviewState];

/** Distinguish an initial version from a private edit. */
export const RevisionMode = {
  /** Build a draft from confirmed answers. */
  Generate: 'generate',
  /** Use the text the member supplied. */
  Replace: 'replace',
} as const;

/** Identify which action needs a matching receipt. */
export const PendingKind = {
  /** Check the generated version before opening it. */
  Generation: 'generation',
  /** Keep the private draft until the replacement is confirmed. */
  Edit: 'edit',
  /** Check the original restart request. */
  Restart: SetupAction.Restart,
  /** Match the approval with the reviewed version. */
  Approve: SetupAction.Approve,
} as const;

/** Select the pending action when recovering a lost reply. */
export type PendingKind = typeof PendingKind[keyof typeof PendingKind];

/** Keep a busy state and its corresponding status check together. */
export const pendingStates = {
  /** Generating a draft leaves no revision to edit until it succeeds. */
  [PendingKind.Generation]: {
    busy: ReviewState.Generating,
    unconfirmed: ReviewState.GenerationUnconfirmed,
  },
  /** Editing retains the unsaved text during a check. */
  [PendingKind.Edit]: { busy: ReviewState.SavingEdit, unconfirmed: ReviewState.EditUnconfirmed },
  /** Restarting retains the reviewed answers until confirmation. */
  [PendingKind.Restart]: { busy: ReviewState.Restarting, unconfirmed: ReviewState.RestartUnconfirmed },
  /** Approving always refers to the displayed revision. */
  [PendingKind.Approve]: { busy: ReviewState.Saving, unconfirmed: ReviewState.Unconfirmed },
} as const;
