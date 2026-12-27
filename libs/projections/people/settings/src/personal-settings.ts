/**
 * @file Save and read each member's progress through the survey and welcome.
 *
 * Workers run this projection. The server reads the result to show a member their next step.
 */
import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import { parseEventByType } from '@opencrane/events/parse';
import {
  surveyStepSavedDataSchema,
  surveyGenerationDataSchema,
  personaRevisedDataSchema,
  personaApprovedDataSchema,
  welcomeStartedDataSchema,
  welcomeAnswerRecordedDataSchema,
  onboardingCompletedDataSchema,
  welcomeArchiveSetDataSchema,
} from '@opencrane/events-agents-onboarding';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';

import type { Survey } from './models/survey.model.ts';
import { restartSurvey, skipSurvey, approvePersona, saveStep } from './survey-progress.logic.ts';
import {
  startWelcome, recordWelcomeAnswer, completeWelcome, setWelcomeArchive,
} from './welcome-progress.logic.ts';

/** Create the tables for current progress and for every persona revision. */
async function create(db: Query): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS personal_settings (
    silo TEXT NOT NULL, member_id TEXT NOT NULL, survey JSONB NOT NULL,
    PRIMARY KEY (silo, member_id))`);
  await db.query(`CREATE TABLE IF NOT EXISTS persona_revisions (
    silo TEXT NOT NULL, member_id TEXT NOT NULL, revision INTEGER NOT NULL,
    record JSONB NOT NULL, PRIMARY KEY (silo, member_id, revision))`);
}

/** Remove both tables so that a rebuild can start again. */
async function drop(db: Query): Promise<void> {
  await db.query('DROP TABLE IF EXISTS persona_revisions');
  await db.query('DROP TABLE IF EXISTS personal_settings');
}

/** Return a member’s saved progress, or null when they have not started. */
export async function readSurvey(db: Query, silo: string, memberId: string): Promise<Survey | null> {
  const result = await db.query<{ survey: Survey }>(
    'SELECT survey FROM personal_settings WHERE silo = $1 AND member_id = $2', [silo, memberId]);
  return result.rows[0]?.survey ?? null;
}

/** Save a new persona revision after all four answers. Earlier revisions remain in their table. */
async function revisePersona(db: Query, survey: Survey, event: EventEnvelope, position: number) {
  const revised = personaRevisedDataSchema.parse(event.data);
  if (survey.steps.length !== 4 || revised.generation !== survey.generation ||
      revised.revision !== (survey.revisionCount ?? 0) + 1) {
    throw new Error('Invalid persona revision');
  }
  const record = { ...revised, eventId: event.id, commandId: event.commandId,
    time: event.time, position };
  await db.query('INSERT INTO persona_revisions VALUES ($1,$2,$3,$4)',
    [event.silo, revised.memberId, revised.revision, JSON.stringify(record)]);
  survey.currentRevision = revised.revision;
  survey.currentRevisionId = event.id;
  survey.revisionCount = revised.revision;
}

/** List every event that can change a member’s survey or welcome. */
const personalEventTypes = Object.values(OnboardingEventType);

/** Find those event types quickly for each replayed event. */
const personalTypes = new Set<string>(personalEventTypes);

/** Replay a checked personal settings change into the member’s current survey. */
async function apply(db: Query, event: EventEnvelope, position: number): Promise<void> {
  if (!personalTypes.has(event.type)) {
    return;
  }
  if (!parseEventByType(event).success || !event.commandId) {
    throw new Error('Invalid survey event');
  }
  const dataSchema = surveyStepSavedDataSchema.or(surveyGenerationDataSchema)
    .or(personaRevisedDataSchema).or(personaApprovedDataSchema)
    .or(welcomeStartedDataSchema).or(welcomeAnswerRecordedDataSchema)
    .or(onboardingCompletedDataSchema).or(welcomeArchiveSetDataSchema);
  const data = dataSchema.parse(event.data);
  const current = await readSurvey(db, event.silo, data.memberId);
  const survey: Survey = current ?? { generation: 1, steps: [], nextStep: 1, position: 0 };
  if (event.type === OnboardingEventType.SurveyRestarted) {
    restartSurvey(survey, event);
  } else if (event.type === OnboardingEventType.SurveySkipped) {
    skipSurvey(survey, data.generation);
  } else if (event.type === OnboardingEventType.PersonaRevised) {
    await revisePersona(db, survey, event, position);
  } else if (event.type === OnboardingEventType.PersonaApproved) {
    approvePersona(survey, event);
  } else if (event.type === OnboardingEventType.WelcomeStarted) {
    startWelcome(survey, event);
  } else if (event.type === OnboardingEventType.WelcomeAnswerRecorded) {
    recordWelcomeAnswer(survey, event, position);
  } else if (event.type === OnboardingEventType.Completed) {
    completeWelcome(survey, event, position);
  } else if (event.type === OnboardingEventType.WelcomeArchiveSet) {
    setWelcomeArchive(survey, event, position);
  } else {
    saveStep(survey, event, position, event.commandId);
  }
  survey.position = position;
  await db.query(`INSERT INTO personal_settings VALUES ($1,$2,$3)
    ON CONFLICT (silo, member_id) DO UPDATE SET survey = $3`,
  [event.silo, data.memberId, JSON.stringify(survey)]);
}

/** Keep the survey and welcome progress that the server reads. */
export const personalSettings: Projection = { name: 'personal-settings', create, drop, apply };
