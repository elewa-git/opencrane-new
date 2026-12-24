/** @file Describe the survey screen and the groups it can show on the work step. */
import type { WorkAnswers } from '@opencrane/protocol';

/** Choose the form or recovery action available during this survey visit. */
export type SurveyState = 'loading' | 'ready' | 'read_failed' | 'saving' | 'failed' | 'unknown'
  | 'unavailable' | 'access_applying' | 'conflict' | 'recovered' | 'signed_out' | 'refused';

/** Keep the group identity and display name for the work step. */
export type GroupRow = {
  /** Send this id with the work answer. */
  groupId: string;
  /** Show this group name on the form. */
  name: string;
};

/** Distinguish a checked group list from a refusal or a temporary failure. */
export type GroupsResult =
  | {
    /** The member may review these groups. */
    kind: 'ready';
    /** List the groups on this page. */
    rows: GroupRow[];
    /** Indicate that another page exists. */
    hasMore: boolean;
  }
  | {
    /** Clear private drafts when access ends. */
    kind: 'refused';
    /** Distinguish an expired session from refused access. */
    status: 401 | 403;
  }
  | {
    /** Allow a retry without changing the work draft. */
    kind: 'failed';
  };

/** Guide the next step after checking a work answer against the saved groups. */
export const WorkDecision = {
  /** Keep the form open while the member corrects or confirms a change. */
  Wait: 'wait',
  /** Advance without submitting the same answer twice. */
  Unchanged: 'unchanged',
  /** Save the checked work description and group ids together. */
  Save: 'save',
} as const;

/** Give the sender an answer only when the member may save it. */
export type WorkCheck =
  | {
    /** Keep the member on this step to check the draft. */
    state: typeof WorkDecision.Wait;
  }
  | {
    /** Continue with the confirmed answer. */
    state: typeof WorkDecision.Unchanged;
  }
  | {
    /** A new answer is ready for submission. */
    state: typeof WorkDecision.Save;
    /** Submit only the description and group ids checked together. */
    answers: WorkAnswers;
  };
