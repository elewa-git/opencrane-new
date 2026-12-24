/** @file Describe the survey screen and the groups it can show on the work step. */
import type { WorkAnswers } from '@opencrane/protocol-agents-survey/types';
import type { PresentationState } from '../../../src/app/core/presentation.types';
import { SetupState } from '../onboarding.types';

/** Keep the page numbers aligned with the saved answer for each step. */
export const SurveyStep = {
  /** Ask how to address the member. */
  Name: 1,
  /** Record a description and the member’s groups. */
  Work: 2,
  /** Ask how the assistant should write. */
  Style: 3,
  /** Choose tasks the member hopes to do. */
  Tasks: 4,
} as const;

/** Select the form, progress or recovery view for the current answers. */
export const SurveyState = {
  ...SetupState,
  /** Allow a retry without discarding the current draft. */
  ReadFailed: 'read_failed',
  /** Explain why the change was refused before a retry. */
  Failed: 'failed',
  /** Wait for a new membership before saving. */
  Applying: 'access_applying',
  /** Ask the member to compare a competing change. */
  Conflict: 'conflict',
  /** Show existing progress beside the unsaved first answer. */
  Recovered: 'recovered',
} as const;

/** Describe one survey screen state. */
export type SurveyState = typeof SurveyState[keyof typeof SurveyState];

/** Keep a missing group list separate from a confirmed loss of access. */
export const GroupStatus = {
  /** Wait for the group list for this visit. */
  Loading: 'loading',
  /** Use only the membership data from the latest read. */
  Ready: 'ready',
  /** Discard private answers after a denial. */
  Refused: 'refused',
  /** Retry the read while keeping the typed description. */
  Failed: 'failed',
} as const;

/** Access refusal closes the form, so the group selector has no refused state. */
export type GroupStatus = Exclude<typeof GroupStatus[keyof typeof GroupStatus], typeof GroupStatus.Refused>;

/** Name the tone requested for assistant replies. */
export const SurveyTone = {
  /** Use direct wording by default. */
  Direct: 'direct',
  /** Use a friendly tone. */
  Warm: 'warm',
  /** Use formal wording. */
  Formal: 'formal',
} as const;

/** Choose how much detail to include in a reply. */
export const ReplyLength = {
  /** Keep replies concise by default. */
  Brief: 'brief',
  /** Ask for a fuller explanation. */
  Detailed: 'detailed',
} as const;

/** Offer the same task ids when displaying and changing a selection. */
export const SuggestedTask = {
  /** Prepare an initial document. */
  Draft: 'draft_documents',
  /** Compare proposals from suppliers. */
  Compare: 'compare_supplier_proposals',
  /** Summarise a meeting. */
  Summarise: 'summarise_meetings',
} as const;

/** Choose how a survey action appears in the shared status component. */
export const SurveyNotice = {
  /** Show a read or submission in progress. */
  Checking: 'checking',
  /** Explain a failed request or conflicting answer. */
  Failed: 'failed',
  /** Hide private answers after losing access. */
  Access: 'access_changed',
  /** Offer a status check instead of a repeated submission. */
  Unconfirmed: 'unknown',
  /** Wait for an outstanding access change. */
  Waiting: 'waiting',
} as const satisfies Record<string, PresentationState>;

/** Distinguish the subject of the saving message in the form. */
export const SaveSubject = {
  /** Refer to the current survey answer. */
  Answer: 'answer',
  /** Refer to a choice to skip setup. */
  Choice: 'choice',
} as const;

/** Restrict saving messages to the two subjects the form can submit. */
export type SaveSubject = typeof SaveSubject[keyof typeof SaveSubject];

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
    kind: typeof GroupStatus.Ready;
    /** List the groups on this page. */
    rows: GroupRow[];
    /** Indicate that another page exists. */
    hasMore: boolean;
  }
  | {
    /** Clear private drafts when access ends. */
    kind: typeof GroupStatus.Refused;
    /** Distinguish an expired session from refused access. */
    status: 401 | 403;
  }
  | {
    /** Allow a retry without changing the work draft. */
    kind: typeof GroupStatus.Failed;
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
