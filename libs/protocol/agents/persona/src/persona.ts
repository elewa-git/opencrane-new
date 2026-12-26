/** @file Check the saved persona and the receipts for its revision or approval. */

import { z } from 'zod';

import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import { recordIdSchema as revisionIdSchema } from '@opencrane/events-fields/ids';
import { surveySummarySchema } from '@opencrane/protocol-agents-onboarding/progress';
import { SurveySaveStatus } from '@opencrane/protocol-agents-survey/choices';

/** Identify which saved change a persona receipt confirms. */
const PersonaOperation = {
  /** Record the member’s approval of the selected version. */
  Approved: OnboardingEventType.PersonaApproved,
  /** Save a new draft or replacement. */
  Revised: OnboardingEventType.PersonaRevised,
  /** Set aside the old answers and begin a new survey. */
  Restarted: OnboardingEventType.SurveyRestarted,
} as const;

const number = z.number();
const integer = number.int();
const revision = integer.positive();
const currentRevision = revision.nullable();
const revisionFields = { revision, revisionId: revisionIdSchema };
const reference = z.object(revisionFields);
const approval = z.object({ ...revisionFields, time: z.iso.datetime() });
const savedApproval = approval.nullable();
const confirmed = z.literal(SurveySaveStatus.Confirmed);
const assigned = z.boolean();

/** Read the saved steps, current revision and any approval without reading the answers. */
export const personaProgressSchema = z.object({
  survey: surveySummarySchema,
  currentRevision,
  approval: savedApproval.optional(),
});

/** Identify the available revisions and which one the member can approve. */
export const personaRevisionListSchema = z.object({
  currentRevision,
  revisions: z.array(reference),
});

/** Read the private draft with its survey generation and current status. */
export const personaDetailSchema = z.object({
  ...revisionFields,
  generation: surveySummarySchema.shape.generation,
  current: z.boolean(),
  replacement: z.string(),
});

/** Require the approved revision and the time when Server recorded it. */
export const personaApprovalReceiptSchema = z.object({
  status: confirmed,
  operation: z.literal(PersonaOperation.Approved),
  commandId: z.string(),
  ...revisionFields,
  time: z.iso.datetime(),
});

/** Confirm which revision was created by the request to generate or edit a draft. */
export const personaRevisionReceiptSchema = z.object({
  status: confirmed,
  operation: z.literal(PersonaOperation.Revised),
  commandId: z.string(),
  ...revisionFields,
});

/** Confirm a restart before clearing the draft and opening a fresh survey. */
export const surveyRestartReceiptSchema = z.object({
  status: confirmed,
  operation: z.literal(PersonaOperation.Restarted),
  commandId: z.string(),
});

/** Check whether a personal assistant is assigned before starting review. */
export const welcomeAvailabilitySchema = z.object({
  status: z.string(),
  assistantAssigned: assigned.optional(),
});
