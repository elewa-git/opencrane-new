/** @file Give Web and Protocol the same survey steps, answer choices and revision modes. */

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

/** Distinguish an initial version from a private edit. */
export const RevisionMode = {
  /** Build a draft from confirmed answers. */
  Generate: 'generate',
  /** Use the text the member supplied. */
  Replace: 'replace',
} as const;
