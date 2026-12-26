/** @file Check the welcome shown on return and the receipts for changes to it. */

import { z } from 'zod';

import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { SetupPage, WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';
import { surveySummarySchema } from '@opencrane/protocol-agents-onboarding/progress';
import { SurveySaveStatus } from '@opencrane/protocol-agents-survey/choices';

import { WelcomeEvent } from './choices.types.ts';
import { welcomeAnswerSchema, welcomeStartSchema } from './welcome-commands.ts';

const requiredStep = z.enum([SetupPage.Survey, SetupPage.Persona]);
const text = z.string();
const nullableText = text.nullable();
const timestamp = z.iso.datetime();
const number = z.number();
const integer = number.int();
const positive = integer.positive();

/** Only a welcome that has yet to start can ask for an earlier setup step. */
const unstarted = z.object({
  status: z.literal(WelcomeStatus.NotStarted),
  nextStep: z.null(),
  answered: z.literal(0),
  assistantAssigned: z.boolean(),
  requiredStep: requiredStep.nullable(),
});

/** Read the saved question with the script and steps accepted by the original commands. */
const started = z.object({
  status: z.enum([WelcomeStatus.Active, WelcomeStatus.Pending, WelcomeStatus.Completed]),
  welcomeId: z.string(),
  scriptVersion: welcomeStartSchema.shape.scriptVersion,
  variant: welcomeStartSchema.shape.variant,
  assignmentStatus: z.string(),
  generation: positive.optional(),
  position: integer.nonnegative(),
  answered: integer,
  nextStep: welcomeAnswerSchema.shape.stepId.nullable(),
  question: nullableText,
  answer: nullableText,
  startedAt: timestamp,
  completedAt: timestamp.nullable(),
});

/** Separate an unstarted welcome from a question, pending completion or saved answer. */
export const savedWelcomeSchema = z.discriminatedUnion('status', [unstarted, started]);

/** Welcome needs an approval reference without the time required during persona review. */
const approval = z.object({ revision: positive, revisionId: z.string() });

/** Check the survey step numbers and approval without reading the private answers. */
export const welcomeProgressSchema = z.object({
  survey: surveySummarySchema,
  approval: approval.nullable(),
});

/** Identify the start or answer whose completion Web needs to follow. */
export const welcomeReceiptSchema = z.object({
  status: z.enum([SurveySaveStatus.Confirmed, WelcomeStatus.Pending]),
  commandId: z.string(),
  operation: z.enum([WelcomeEvent.Started, WelcomeEvent.Answered]),
});

/** Apply an archive choice only to the welcome and position the member saw. */
export const welcomeArchiveCommandSchema = z.strictObject({
  commandId: idSchema,
  welcomeId: idSchema,
  archived: z.boolean(),
  expectedArchivePosition: welcomeStartSchema.shape.expectedPosition,
});

/** Require the confirmed archive change and its new position. */
export const welcomeArchiveReceiptSchema = z.object({
  status: z.literal(SurveySaveStatus.Confirmed),
  commandId: z.string(),
  operation: z.literal(WelcomeEvent.Archived),
  position: positive,
});
