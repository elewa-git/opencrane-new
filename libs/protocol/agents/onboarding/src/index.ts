/** @file Expose the setup entry, persona review and welcome contracts used by Protocol. */

export { onboardingEntrySchema } from './progress.ts';
export type {
  SurveyCommand, PersonaCommand, WelcomeCommand, WelcomeArchiveCommand,
} from './commands.types.ts';
export {
  personaProgressSchema, personaRevisionListSchema, personaDetailSchema,
  personaApprovalReceiptSchema, personaRevisionReceiptSchema, surveyRestartReceiptSchema,
  welcomeAvailabilitySchema, matchesCurrentRevision, type PersonaProgress, type PersonaDetail,
} from './persona.ts';
export {
  savedWelcomeSchema, welcomeProgressSchema, welcomeReceiptSchema, type SavedWelcome,
  welcomeArchiveCommandSchema, welcomeArchiveReceiptSchema,
} from './welcome.ts';
export { welcomeStartSchema, welcomeAnswerSchema, welcomeCommandSchema }
  from './welcome-commands.ts';
