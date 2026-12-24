/** @file Describe the survey screen and the groups it can show on the work step. */

/** Choose the form or recovery action available during this survey visit. */
export type SurveyState = 'loading' | 'ready' | 'read_failed' | 'saving' | 'failed' | 'unknown'
  | 'unavailable' | 'access_applying' | 'conflict' | 'recovered' | 'signed_out' | 'refused';

/** Keep the group identity and display name for the work step. */
export type GroupRow = {
  /** Send this id with the work answer. */
  groupId: string;
  /** Show this group name on the form. */
  name: string
};

/** Distinguish a checked group list from a refusal or a temporary failure. */
export type GroupsResult =
  | {
    /** The member may review these groups. */
    kind: 'ready';
    /** List the groups on this page. */
    rows: GroupRow[];
    /** Indicate that another page exists. */
    hasMore: boolean
  }
  | {
    /** Clear private drafts when access ends. */
    kind: 'refused';
    /** Distinguish an expired session from refused access. */
    status: 401 | 403
  }
  | {
    /** Allow a retry without changing the work draft. */
    kind: 'failed'
  };
