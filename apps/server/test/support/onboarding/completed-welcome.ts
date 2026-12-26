/** @file Save a completed personal welcome before exercising chat and Memory routes. */

import { surveyHistory } from '@opencrane/agents-personal-onboarding/survey/history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { appendEvent } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { personalSettings } from '@opencrane/projections/personal-settings';
import type { ProjectionRunner } from '@opencrane/projections/runner';
import type { WelcomeOverrides } from './welcome-example.types.ts';

const defaultMember = { silo: 'test', memberId: 'alice' };
const surveySteps = 4;
const exampleSuffix = '1';
const completionSource = 'opencrane-ops';

/** Keep the saved welcome sequence independent of the catalogue that validates each record. */
const WelcomeRecord = {
  /** Save one encrypted survey answer. */
  SurveyStepSaved: 'onboarding.survey_step_saved',
  /** Fix the questions for the member when welcome begins. */
  Started: 'onboarding.welcome_started',
  /** Save the answer that lets the member continue to the workspace. */
  Answered: 'onboarding.welcome_answer_recorded',
  /** Confirm that the worker saw the final answer. */
  Completed: 'onboarding.completed',
} as const;

/** Save each welcome event under the same identity as the chat session. */
export async function appendWelcomeExample(
  store: EventStore,
  type: string,
  overrides: WelcomeOverrides = {},
  id?: string,
  member = defaultMember,
)
{
  const definition = getEventDefinition(type);
  if (!definition)
    throw new Error(`No welcome example registered for ${type}`);
  const fields = { ...definition.example, memberId: member.memberId, ...overrides };
  const data = definition.dataSchema.parse(fields);
  const completed = type === WelcomeRecord.Completed;
  const principal = completed
    ? { kind: PrincipalKind.System, id: 'onboarding-completion' }
    : { kind: PrincipalKind.Human, id: member.memberId };
  const source = completed ? completionSource : EventSource.Server;
  const options = {
    ...(id === undefined ? {} : { id }),
    silo: member.silo,
    subject: 'personal-' + member.memberId,
    type,
    data,
    principal,
    source,
  };
  return appendEvent(store, options);
}

/** Give each member a distinct completed welcome while keeping the original example ids. */
export async function completeWelcome(store: EventStore, member = defaultMember)
{
  const reader = { store, silo: member.silo };
  const history = await surveyHistory(reader, member.memberId);
  if (history.welcome?.completion)
    return;

  const suffix = member === defaultMember ? exampleSuffix : member.memberId;
  const welcomeId = 'welcome-' + suffix;
  const finalAnswerId = 'answer-' + suffix;
  for (let step = 1; step <= surveySteps; step++) {
    const answer = { step };
    await appendWelcomeExample(store, WelcomeRecord.SurveyStepSaved, answer, undefined, member);
  }
  const welcome = { welcomeId };
  await appendWelcomeExample(store, WelcomeRecord.Started, welcome, welcomeId, member);
  await appendWelcomeExample(store, WelcomeRecord.Answered, welcome, finalAnswerId, member);
  const completion = { welcomeId, finalAnswerId };
  await appendWelcomeExample(store, WelcomeRecord.Completed, completion, undefined, member);
}

/** Make the completed welcome visible to routes that read personal settings. */
export async function completeChatWelcome(store: EventStore, runner: ProjectionRunner)
{
  await completeWelcome(store);
  await runner.initialise(personalSettings);
  await runner.run(personalSettings);
}
