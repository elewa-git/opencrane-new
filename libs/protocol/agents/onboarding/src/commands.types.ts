import type { z } from 'zod';
import type { SurveyAction } from '@opencrane/protocol-agents-survey';
import type { surveyCommandSchema } from '@opencrane/protocol-agents-survey/commands';
import type { welcomeCommandSchema } from './welcome-commands.ts';
import type { welcomeArchiveCommandSchema } from './welcome.ts';

type SurveyChange = z.input<typeof surveyCommandSchema>;

/** The survey screen can only save an answer or skip the survey. */
export type SurveyCommand = Extract<SurveyChange, { operation: SurveyAction['operation'] }>;

/** Persona review can revise, approve or restart the survey. */
export type PersonaCommand = Exclude<SurveyChange, SurveyCommand>;

/** Use the operation to distinguish a start from an answer to a saved question. */
export type WelcomeCommand = z.input<typeof welcomeCommandSchema>;

/** Apply an archive choice to the last position the member saw. */
export type WelcomeArchiveCommand = z.input<typeof welcomeArchiveCommandSchema>;
