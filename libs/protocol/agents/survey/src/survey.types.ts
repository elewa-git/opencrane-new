/** @file Limit each setup screen to the survey changes it can submit. */

import type { z } from 'zod';
import type { SurveyOperation } from './choices.ts';
import type { surveyCommandSchema } from './survey-commands.ts';
import type { savedName, savedWork, savedStyle, savedTasks } from './survey.ts';

/** Fields available to the name and pronoun form. */
export type NameAnswers = z.infer<typeof savedName>;

/** Saved work details before Web checks the current group list. */
export type WorkAnswers = z.infer<typeof savedWork>;

/** Saved writing preferences for the third step. */
export type StyleAnswers = z.infer<typeof savedStyle>;
/** Saved tasks for the last step. */
export type TaskAnswers = z.infer<typeof savedTasks>;

/** Associate each answer with its numbered step. */
type SurveyAnswers = NameAnswers | WorkAnswers | StyleAnswers | TaskAnswers;
/** Allow the form to skip the survey or submit one answer. */
export type SurveyAction = {
  /** Leave the remaining answers blank. */
  operation: typeof SurveyOperation.Skip
} | {
  /** Submit one step for the current survey. */
  operation: typeof SurveyOperation.SaveAnswer;
  /** Include the step number and the fields for that step. */
  answers: SurveyAnswers
};

/** Include both survey changes and persona changes in the command check. */
type SurveyChange = z.input<typeof surveyCommandSchema>;

/** The survey screen can only save an answer or skip the survey. */
export type SurveyCommand = Extract<SurveyChange, {
  /** Limit the form to the two operations that use survey answers. */
  operation: SurveyAction['operation']
}>;

/** Persona review can revise, approve or restart the survey. */
export type PersonaCommand = Exclude<SurveyChange, SurveyCommand>;
