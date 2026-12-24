/** @file Save a completed personal welcome before exercising chat and Memory routes. */

import { personalSettings, type ProjectionRunner } from '@opencrane/projections';
import { surveyHistory } from '@opencrane/agents-personal-onboarding/survey/history';
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store';
import { appendEvent } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { WelcomeOverrides } from './welcome-example.types.ts';

const defaultMember = { silo: 'test', memberId: 'alice' };

/** Save each welcome event under the same identity as the chat session. */
export async function appendWelcomeExample(store: EventStore, type: string,
  overrides: WelcomeOverrides = {}, id?: string, member = defaultMember) {
  const example = getEventDefinition(type)!.example;
  const fields = z.record(z.string(), z.unknown()).parse(example);
  const data = { ...fields, memberId: member.memberId, ...overrides };
  const completed = type === 'onboarding.completed';
  const principal = completed
    ? { kind: 'system' as const, id: 'onboarding-completion' }
    : { kind: 'human' as const, id: member.memberId };
  const source = completed ? 'opencrane-ops' : 'opencrane-server';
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
export async function completeWelcome(store: EventStore, member = defaultMember) {
  const history = await surveyHistory({ store, silo: member.silo }, member.memberId);
  if (history.welcome?.completion) return;
  const suffix = member === defaultMember ? '1' : member.memberId;
  const welcomeId = 'welcome-' + suffix;
  const finalAnswerId = 'answer-' + suffix;
  for (let step = 1; step <= 4; step++) {
    await appendWelcomeExample(store, 'onboarding.survey_step_saved', { step }, undefined, member);
  }
  await appendWelcomeExample(store, 'onboarding.welcome_started', { welcomeId }, welcomeId, member);
  await appendWelcomeExample(store, 'onboarding.welcome_answer_recorded', { welcomeId },
    finalAnswerId, member);
  await appendWelcomeExample(store, 'onboarding.completed', { welcomeId, finalAnswerId },
    undefined, member);
}

export async function completeChatWelcome(store: EventStore, runner: ProjectionRunner) {
  await completeWelcome(store);
  await runner.initialise(personalSettings);
  await runner.run(personalSettings);
}
