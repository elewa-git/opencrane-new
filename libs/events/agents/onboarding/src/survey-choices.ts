/** @file Check the survey fields used by saved records and the browser form. */
import { z } from 'zod';

/** Keep the page numbers aligned with the saved answer for each step. */
export const answerStep = {
  /** Ask how to address the member. */
  Name: z.literal(1),
  /** Record a description and the member’s groups. */
  Work: z.literal(2),
  /** Ask how the assistant should write. */
  Style: z.literal(3),
  /** Choose tasks the member hopes to do. */
  Tasks: z.literal(4),
} as const;

/** Name the tone requested for assistant replies. */
const SurveyTone = {
  /** Use direct wording by default. */
  Direct: 'direct',
  /** Use a friendly tone. */
  Warm: 'warm',
  /** Use formal wording. */
  Formal: 'formal',
} as const;
const surveyToneValues = Object.values(SurveyTone);

/** Accept only the three tones supported by the survey. */
export const toneSchema = z.enum(surveyToneValues);

/** Choose how much detail to include in a reply. */
const ReplyLength = {
  /** Keep replies concise by default. */
  Brief: 'brief',
  /** Ask for a fuller explanation. */
  Detailed: 'detailed',
} as const;
const replyLengthValues = Object.values(ReplyLength);

/** Keep the saved preference for short or detailed replies. */
export const replyLengthSchema = z.enum(replyLengthValues);

/** Offer the same task ids when displaying and changing a selection. */
const SuggestedTask = {
  /** Prepare an initial document. */
  Draft: 'draft_documents',
  /** Compare proposals from suppliers. */
  Compare: 'compare_supplier_proposals',
  /** Summarise a meeting. */
  Summarise: 'summarise_meetings',
} as const;
const suggestedTaskValues = Object.values(SuggestedTask);

/** Check one of the task IDs offered on the final page. */
export const suggestedTaskSchema = z.enum(suggestedTaskValues);

/** Distinguish an initial version from a private edit. */
const RevisionMode = {
  /** Build a draft from confirmed answers. */
  Generate: 'generate',
  /** Use the text the member supplied. */
  Replace: 'replace',
} as const;
const revisionModeValues = Object.values(RevisionMode);

/** Identify whether the member requested a draft or supplied a replacement. */
export const revisionModeSchema = z.enum(revisionModeValues);
