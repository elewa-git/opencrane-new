import { chatIdSchema as idSchema } from '@opencrane/events';
import { z } from 'zod';
import { surveySummarySchema } from './progress.ts';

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
const welcomeProgressSchema = z.object({
  survey: surveySummarySchema,
  approval: z.object({ revision: z.number().int().positive(),
    revisionId: z.string() }).nullable(),
});
const welcomeReceiptSchema = z.object({ status: z.enum(['confirmed', 'completion_pending']),
  commandId: z.string(), operation: z.enum(['onboarding.welcome_started',
    'onboarding.welcome_answer_recorded']) });
type SavedWelcome = z.infer<typeof savedWelcomeSchema>;

const archiveInput = z.strictObject({
  commandId: idSchema, welcomeId: idSchema, archived: z.boolean(),
  expectedArchivePosition: z.int().nonnegative(),
});

export { archiveInput as welcomeArchiveCommandSchema };

type WelcomeArchiveCommand = {
  commandId: string;
  welcomeId: string;
  archived: boolean;
  expectedArchivePosition: number;
};
const welcomeArchiveReceiptSchema = z.object({
  status: z.literal('confirmed'), commandId: z.string(),
  operation: z.literal('onboarding.welcome_archive_set'),
  position: z.number().int().positive(),
});

export {
  savedWelcomeSchema, welcomeProgressSchema, welcomeReceiptSchema, type SavedWelcome,
  welcomeArchiveReceiptSchema, type WelcomeArchiveCommand,
};
