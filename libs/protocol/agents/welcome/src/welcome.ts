/** @file Check the welcome shown on return and the receipts for changes to it. */

import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { z } from 'zod';
import { surveySummarySchema } from '@opencrane/protocol-agents-onboarding/progress';

/** Separate an unstarted welcome from a question, pending completion or saved answer. */
const savedWelcomeSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('not_started'), nextStep: z.null(), answered: z.literal(0),
    assistantAssigned: z.boolean(), requiredStep: z.enum(['survey', 'persona']).nullable() }),
  z.object({
    status: z.enum(['welcome_active', 'completion_pending', 'completed']),
    welcomeId: z.string(), scriptVersion: z.literal('welcome-v1'),
    variant: z.enum(['assistant', 'no_assistant']),
    assignmentStatus: z.string(), generation: z.number().int().positive().optional(),
    position: z.number().int().nonnegative(), answered: z.number().int(),
    nextStep: z.enum(['weekly_help', 'continue_to_workspace']).nullable(),
    question: z.string().nullable(), answer: z.string().nullable(),
    startedAt: z.iso.datetime(), completedAt: z.iso.datetime().nullable(),
  }),
]);
/** Check the survey step numbers and approval without reading the private answers. */
const welcomeProgressSchema = z.object({
  survey: surveySummarySchema,
  approval: z.object({ revision: z.number().int().positive(),
    revisionId: z.string() }).nullable(),
});
/** Identify the start or answer whose completion Web needs to follow. */
const welcomeReceiptSchema = z.object({ status: z.enum(['confirmed', 'completion_pending']),
  commandId: z.string(), operation: z.enum(['onboarding.welcome_started',
    'onboarding.welcome_answer_recorded']) });
/** Use these checked fields to reopen the current welcome after a reload. */
type SavedWelcome = z.infer<typeof savedWelcomeSchema>;

/** Apply an archive choice only to the welcome and position the member saw. */
const archiveInput = z.strictObject({
  commandId: idSchema, welcomeId: idSchema, archived: z.boolean(),
  expectedArchivePosition: z.int().nonnegative(),
});

export { archiveInput as welcomeArchiveCommandSchema };

/** Require the confirmed archive change and its new position. */
const welcomeArchiveReceiptSchema = z.object({
  status: z.literal('confirmed'), commandId: z.string(),
  operation: z.literal('onboarding.welcome_archive_set'),
  position: z.number().int().positive(),
});

export {
  savedWelcomeSchema, welcomeProgressSchema, welcomeReceiptSchema, type SavedWelcome,
  welcomeArchiveReceiptSchema,
};
