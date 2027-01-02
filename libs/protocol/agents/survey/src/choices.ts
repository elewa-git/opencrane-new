/** @file Give Web and Protocol the same survey steps, answer choices and revision modes. */

import {
  answerStep,
  replyLengthSchema,
  revisionModeSchema,
  suggestedTaskSchema,
  toneSchema,
} from '@opencrane/events-agents-onboarding/choices';

/** Keep the page numbers aligned with the saved answer for each step. */
export const SurveyStep = {
  /** Ask how to address the member. */
  Name: answerStep.Name.value,
  /** Record a description and the member’s groups. */
  Work: answerStep.Work.value,
  /** Ask how the assistant should write. */
  Style: answerStep.Style.value,
  /** Choose tasks the member hopes to do. */
  Tasks: answerStep.Tasks.value,
} as const;

/** Count the four saved survey answers before offering review or welcome. */
export const surveyStepCount = SurveyStep.Tasks;

/** Name the tone requested for assistant replies. */
export const SurveyTone = {
  /** Use direct wording by default. */
  Direct: toneSchema.enum.direct,
  /** Use a friendly tone. */
  Warm: toneSchema.enum.warm,
  /** Use formal wording. */
  Formal: toneSchema.enum.formal,
} as const;

/** Choose how much detail to include in a reply. */
export const ReplyLength = {
  /** Keep replies concise by default. */
  Brief: replyLengthSchema.enum.brief,
  /** Ask for a fuller explanation. */
  Detailed: replyLengthSchema.enum.detailed,
} as const;

/** Offer the same task ids when displaying and changing a selection. */
export const SuggestedTask = {
  /** Prepare an initial document. */
  Draft: suggestedTaskSchema.enum.draft_documents,
  /** Compare proposals from suppliers. */
  Compare: suggestedTaskSchema.enum.compare_supplier_proposals,
  /** Summarise a meeting. */
  Summarise: suggestedTaskSchema.enum.summarise_meetings,
} as const;

/** Distinguish an initial version from a private edit. */
export const RevisionMode = {
  /** Build a draft from confirmed answers. */
  Generate: revisionModeSchema.enum.generate,
  /** Use the text the member supplied. */
  Replace: revisionModeSchema.enum.replace,
} as const;

/** Identify a survey or persona change before Web selects the route for it. */
export const SurveyOperation = {
  /** Record one checked survey answer. */
  SaveAnswer: 'save_step',
  /** Leave setup when Server offers the choice. */
  Skip: 'skip',
  /** Clear the current set of answers after confirmation. */
  Restart: 'restart',
  /** Generate a persona or save a replacement. */
  Revise: 'revise',
  /** Accept the version the member has reviewed. */
  Approve: 'approve',
} as const;

/** Separate a recorded answer from a request whose result the member must check. */
export const SurveySaveStatus = {
  /** Let the form advance only after the server confirms the change. */
  Confirmed: 'confirmed',
  /** Check the original command ID before submitting another answer. */
  Unconfirmed: 'unknown',
} as const;
