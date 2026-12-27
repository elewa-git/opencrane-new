/**
 * @file Decide how a member moves through the welcome that follows the survey.
 *
 * Each rule refuses an event that belongs to another welcome or arrives out of order.
 */
import {
  WelcomeAssignment, WelcomeStep, WelcomeVariant,
} from '@opencrane/events-agents-onboarding/names';
import {
  welcomeStartedDataSchema, welcomeAnswerRecordedDataSchema, onboardingCompletedDataSchema,
  welcomeArchiveSetDataSchema,
} from '@opencrane/events-agents-onboarding';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';

import type { Survey } from './models/survey.model.ts';

/** Bind the welcome script to the saved assignment and any approved persona revision. */
export function startWelcome(survey: Survey, event: EventEnvelope)
{
  const data = welcomeStartedDataSchema.parse(event.data);
  if (survey.welcome || data.welcomeId !== event.id ||
      data.generation !== survey.generation || survey.steps.length !== 4) {
    throw new Error('Invalid welcome start');
  }
  if (data.variant === WelcomeVariant.Assistant &&
      (survey.approvedRevision !== data.revision ||
       survey.approvedRevisionId !== data.revisionId || !data.assistantId ||
       data.assignmentStatus !== WelcomeAssignment.Assigned)) {
    throw new Error('Invalid welcome revision');
  }
  if (data.variant === WelcomeVariant.WithoutAssistant &&
      (data.revision !== null || data.revisionId !== null || data.assistantId !== null ||
       data.assignmentStatus === WelcomeAssignment.Assigned)) {
    throw new Error('Invalid welcome variant');
  }
  survey.welcome = { welcomeId: data.welcomeId, scriptVersion: data.scriptVersion,
    variant: data.variant, assignmentStatus: data.assignmentStatus,
    generation: data.generation, revision: data.revision,
    revisionId: data.revisionId, assistantId: data.assistantId, startedAt: event.time,
    answered: 0, status: WelcomeStatus.Active, answers: [], archived: false, archivePosition: 0 };
}

/** Accept one answer for the step selected when this welcome began. */
export function recordWelcomeAnswer(survey: Survey, event: EventEnvelope, position: number)
{
  const data = welcomeAnswerRecordedDataSchema.parse(event.data);
  const welcome = survey.welcome;
  const expectedStep = welcome?.variant === WelcomeVariant.Assistant ?
    WelcomeStep.WeeklyHelp : WelcomeStep.Continue;
  if (!welcome || welcome.answered || data.welcomeId !== welcome.welcomeId ||
      data.generation !== welcome.generation || data.scriptVersion !== welcome.scriptVersion ||
      data.stepId !== expectedStep)
    throw new Error('Invalid welcome answer');
  welcome.answers.push({ eventId: event.id, commandId: event.commandId!, position,
    encrypted: data.encrypted, encryptedDigest: data.encryptedDigest,
    keyRef: data.keyRef });
  welcome.answered = 1;
  welcome.status = WelcomeStatus.Pending;
}

/** Finish the welcome only when it names the saved final answer. */
export function completeWelcome(survey: Survey, event: EventEnvelope, position: number)
{
  const data = onboardingCompletedDataSchema.parse(event.data);
  const welcome = survey.welcome;
  if (!welcome || welcome.status !== WelcomeStatus.Pending ||
      welcome.answers[0]?.eventId !== data.finalAnswerId ||
      welcome.welcomeId !== data.welcomeId || welcome.generation !== data.generation ||
      welcome.scriptVersion !== data.scriptVersion || welcome.variant !== data.variant) {
    throw new Error('Invalid welcome completion');
  }
  welcome.status = WelcomeStatus.Completed;
  welcome.completedAt = event.time;
  welcome.completionPosition = position;
  welcome.finalAnswerId = data.finalAnswerId;
}

/** Move a finished welcome into or out of the member’s archive. */
export function setWelcomeArchive(survey: Survey, event: EventEnvelope, position: number)
{
  const data = welcomeArchiveSetDataSchema.parse(event.data);
  const welcome = survey.welcome;
  if (!welcome || welcome.status !== WelcomeStatus.Completed || data.welcomeId !== welcome.welcomeId ||
      data.generation !== welcome.generation) {
    throw new Error('Invalid welcome archive choice');
  }
  welcome.archived = data.archived;
  welcome.archivePosition = position;
}
