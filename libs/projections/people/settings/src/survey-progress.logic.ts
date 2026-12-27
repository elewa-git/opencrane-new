/**
 * @file Decide how a survey answer, restart, skip or approval changes a member's progress.
 *
 * Each rule refuses an event that does not follow the progress already saved.
 */
import {
  surveyStepSavedDataSchema, surveyGenerationDataSchema, personaApprovedDataSchema,
} from '@opencrane/events-agents-onboarding';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';

import type { Survey, SavedStep } from './models/survey.model.ts';

/** Clear the answers for a new attempt. Keep a welcome that the member already finished. */
export function restartSurvey(survey: Survey, event: EventEnvelope)
{
  const data = surveyGenerationDataSchema.parse(event.data);
  if (data.generation !== survey.generation + 1) {
    throw new Error('Invalid survey generation');
  }
  survey.generation = data.generation;
  survey.steps = [];
  survey.nextStep = 1;
  if (survey.welcome?.status !== WelcomeStatus.Completed)
    delete survey.welcome;
  delete survey.currentRevision;
  delete survey.currentRevisionId;
}

/**
 * Allow one skip, and only before the welcome is finished. The commands and replay share this rule.
 */
export function surveyCanBeSkipped(skipped: boolean | undefined, completed: boolean) {
  return !skipped && !completed;
}

/** Record that the member skipped the current survey. */
export function skipSurvey(survey: Survey, generation: number)
{
  if (generation !== survey.generation ||
      !surveyCanBeSkipped(survey.skipped, survey.welcome?.status === WelcomeStatus.Completed)) {
    throw new Error('Invalid survey skip');
  }
  survey.skipped = true;
}

/** Record approval only for the revision the member can currently see. */
export function approvePersona(survey: Survey, event: EventEnvelope)
{
  const approved = personaApprovedDataSchema.parse(event.data);
  if (approved.generation !== survey.generation ||
      approved.revision !== survey.currentRevision ||
      approved.revisionId !== survey.currentRevisionId) {
    throw new Error('Invalid persona approval');
  }
  survey.approvedRevision = approved.revision;
  survey.approvedRevisionId = approved.revisionId;
  survey.approvedTime = event.time;
}

/** Save one answer and remove any later ones. The member must then review a new persona. */
export function saveStep(survey: Survey, event: EventEnvelope, position: number, commandId: string)
{
  const data = surveyStepSavedDataSchema.parse(event.data);
  if (data.generation !== survey.generation || data.step > survey.steps.length + 1) {
    throw new Error('Invalid survey progress');
  }
  // Keep later answers in event history. Editing a step removes them from current progress.
  survey.steps = survey.steps.slice(0, data.step - 1);
  const saved: SavedStep = { step: data.step, ciphertext: data.ciphertext,
    ciphertextDigest: data.ciphertextDigest, keyId: data.keyId,
    eventId: event.id, commandId, time: event.time, position };
  survey.steps.push(saved);
  survey.nextStep = data.step === 4 ? null : data.step + 1;
  delete survey.currentRevision;
  delete survey.currentRevisionId;
  if (survey.welcome?.status !== WelcomeStatus.Completed)
    delete survey.welcome;
}
