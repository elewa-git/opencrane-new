import type { EventStore } from '@opencrane/event-store';
import { appendEvent } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events';

export async function appendWelcomeExample(store: EventStore, type: string,
  overrides: Record<string, unknown> = {}, id?: string) {
  const example = getEventDefinition(type)!.example;
  const data = { ...example, ...overrides };
  const completed = type === 'onboarding.completed';
  const principal = completed
    ? { kind: 'system' as const, id: 'onboarding-completion' }
    : { kind: 'human' as const, id: 'alice' };
  const source = completed ? 'opencrane-ops' : 'opencrane-server';
  const options = { silo: 'test', subject: 'personal-alice', type, data, principal, source, id };
  return appendEvent(store, options);
}

export async function completeWelcome(store: EventStore) {
  for (let step = 1; step <= 4; step++) {
    await appendWelcomeExample(store, 'onboarding.survey_step_saved', { step });
  }
  await appendWelcomeExample(store, 'onboarding.welcome_started', {}, 'welcome-1');
  await appendWelcomeExample(store, 'onboarding.welcome_answer_recorded', {}, 'answer-1');
  await appendWelcomeExample(store, 'onboarding.completed');
}
