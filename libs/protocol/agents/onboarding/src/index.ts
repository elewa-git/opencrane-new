/** @file Expose the setup entry and persona review contracts used by Protocol. */

export { onboardingEntrySchema } from './progress.ts';
export {
  personaProgressSchema, personaRevisionListSchema, personaDetailSchema,
  personaApprovalReceiptSchema, personaRevisionReceiptSchema, surveyRestartReceiptSchema,
  welcomeAvailabilitySchema, matchesCurrentRevision, type PersonaProgress, type PersonaDetail,
} from './persona.ts';
