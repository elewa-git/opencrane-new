import { z } from 'zod';

const revisionIdSchema = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/u);
const personaProgressSchema = z.object({
  survey: z.object({
    generation: z.number().int().positive(), position: z.number().int().nonnegative(),
    steps: z.array(z.unknown()),
  }),
  currentRevision: z.number().int().positive().nullable(),
  approval: z.object({ revision: z.number().int().positive(),
    revisionId: revisionIdSchema, time: z.iso.datetime() }).nullable().optional(),
});
const personaRevisionListSchema = z.object({
  currentRevision: z.number().int().positive().nullable(),
  revisions: z.array(z.object({ revision: z.number().int().positive(),
    revisionId: revisionIdSchema })),
});
const personaDetailSchema = z.object({
  revision: z.number().int().positive(), revisionId: revisionIdSchema,
  generation: z.number().int().positive(), current: z.boolean(), replacement: z.string(),
});
const personaApprovalReceiptSchema = z.object({
  status: z.literal('confirmed'), operation: z.literal('onboarding.persona_approved'),
  commandId: z.string(), revision: z.number().int().positive(), revisionId: revisionIdSchema,
  time: z.iso.datetime(),
});
const personaRevisionReceiptSchema = z.object({
  status: z.literal('confirmed'), operation: z.literal('onboarding.persona_revised'),
  commandId: z.string(), revision: z.number().int().positive(), revisionId: revisionIdSchema,
});
const surveyRestartReceiptSchema = z.object({
  status: z.literal('confirmed'), operation: z.literal('onboarding.survey_restarted'),
  commandId: z.string(),
});
const welcomeAvailabilitySchema = z.object({
  status: z.string(), assistantAssigned: z.boolean().optional(),
});
type PersonaProgress = z.infer<typeof personaProgressSchema>;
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
