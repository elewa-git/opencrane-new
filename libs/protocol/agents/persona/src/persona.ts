/** @file Check the saved persona and match its revision and survey before offering approval. */

import { z } from 'zod';
import { surveySummarySchema } from '@opencrane/protocol-agents-onboarding/progress';

/** Keep revision IDs safe to include as one path segment. */
const revisionIdSchema = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/u);
/** Read the saved steps, current revision and any approval without reading the answers. */
const personaProgressSchema = z.object({
  survey: surveySummarySchema,
  currentRevision: z.number().int().positive().nullable(),
  approval: z.object({ revision: z.number().int().positive(),
    revisionId: revisionIdSchema, time: z.iso.datetime() }).nullable().optional(),
});
/** Identify the available revisions and which one the member can approve. */
const personaRevisionListSchema = z.object({
  currentRevision: z.number().int().positive().nullable(),
  revisions: z.array(z.object({ revision: z.number().int().positive(),
    revisionId: revisionIdSchema })),
});
/** Read the private draft with its survey generation and current status. */
const personaDetailSchema = z.object({
  revision: z.number().int().positive(), revisionId: revisionIdSchema,
  generation: z.number().int().positive(), current: z.boolean(), replacement: z.string(),
});
/** Require the approved revision and the time when Server recorded it. */
const personaApprovalReceiptSchema = z.object({
  status: z.literal('confirmed'), operation: z.literal('onboarding.persona_approved'),
  commandId: z.string(), revision: z.number().int().positive(), revisionId: revisionIdSchema,
  time: z.iso.datetime(),
});
/** Confirm which revision was created by the request to generate or edit a draft. */
const personaRevisionReceiptSchema = z.object({
  status: z.literal('confirmed'), operation: z.literal('onboarding.persona_revised'),
  commandId: z.string(), revision: z.number().int().positive(), revisionId: revisionIdSchema,
});
/** Confirm a restart before clearing the draft and opening a fresh survey. */
const surveyRestartReceiptSchema = z.object({
  status: z.literal('confirmed'), operation: z.literal('onboarding.survey_restarted'),
  commandId: z.string(),
});
/** Check whether a personal assistant is assigned before starting review. */
const welcomeAvailabilitySchema = z.object({
  status: z.string(), assistantAssigned: z.boolean().optional(),
});
/** Use the checked summary to decide which revision to load. */
type PersonaProgress = z.infer<typeof personaProgressSchema>;
/** Use the checked draft to present the member’s private text for review. */
type PersonaDetail = z.infer<typeof personaDetailSchema>;

/** Only offer approval for the current ID, revision number and survey generation. */
function matchesCurrentRevision(detail: PersonaDetail, revisionId: string, progress: PersonaProgress): boolean {
  return detail.current && detail.revision === progress.currentRevision &&
    detail.revisionId === revisionId && detail.generation === progress.survey.generation;
}

export {
  personaProgressSchema, personaRevisionListSchema, personaDetailSchema,
  personaApprovalReceiptSchema, personaRevisionReceiptSchema, surveyRestartReceiptSchema,
  welcomeAvailabilitySchema, matchesCurrentRevision, type PersonaProgress, type PersonaDetail,
};
