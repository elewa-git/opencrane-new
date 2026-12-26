/** @file Confirm a saved welcome answer against its original assignment and script. */
import { isDeepStrictEqual } from 'node:util';

import {
  OnboardingEventType,
  welcomeCompletionPrincipal,
  welcomeConfirmation,
  WelcomeVariant,
  WelcomeStep,
} from '@opencrane/events-agents-onboarding/names';
import { sha256Hex } from '@opencrane/events-digest';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { assistantCreatedDataSchema, AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import {
  onboardingCompletedDataSchema,
  welcomeAnswerRecordedDataSchema,
  welcomeStartedDataSchema,
} from '@opencrane/events-agents-onboarding';
import { welcomeCompletionQueue } from '@opencrane/events/handlers';
import { parseEventByType } from '@opencrane/events/parse';
import {
  computerLifecyclePrincipal,
  EventSource,
  PrincipalKind,
} from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers/registration';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { currentMembership } from '@opencrane/people/ownership/state';

type Store = Pick<EventStore, 'readStream' | 'head' | 'append' | 'clock'>;

/** Give retries of the same saved answer one completion command identity. */
function completionId(silo: string, memberId: string, answerId: string): string {
  const digest = sha256Hex([silo, memberId, answerId].join('\0'));
  const suffix = digest.slice(0, 32);
  return `welcome-complete-${suffix}`;
}

/** Load personal history with its own deadline outside the short access check. */
async function personalHistory(store: Store, subject: string): Promise<StoredEvent[]> {
  const rows: StoredEvent[] = [];
  const deadline = performance.now() + 10_000;
  for await (const row of store.readStream(subject, 1, deadline)) rows.push(row);
  return rows;
}

/** Track the current start and answer while preserving any saved completion. */
function currentWelcome(rows: StoredEvent[]) {
  let start: StoredEvent | undefined;
  let answer: StoredEvent | undefined;
  let completed: StoredEvent | undefined;
  for (const row of rows) {
    if (row.event.type === OnboardingEventType.WelcomeStarted) {
      start = row;
      answer = undefined;
    } else if (row.event.type === OnboardingEventType.WelcomeAnswerRecorded) {
      answer = row;
    } else if (row.event.type === OnboardingEventType.Completed) {
      completed = row;
    } else if ((row.event.type === OnboardingEventType.SurveyRestarted ||
        row.event.type === OnboardingEventType.SurveyStepSaved) && !completed) {
      start = undefined;
      answer = undefined;
    }
  }
  return { start, answer, completed };
}

/** Verify the assigned personal assistant and remember its position for the final check. */
async function checkAssistant(store: Store, silo: string, memberId: string,
  assistantId: string) {
  const expectedId = personalAssistantId(silo, memberId);
  if (assistantId !== expectedId) throw new Error('Invalid welcome assistant');
  const subject = `assistant-${assistantId}`;
  const deadline = performance.now() + 10_000;
  const position = await store.head(subject, deadline);
  for await (const row of store.readStream(subject, 1, deadline)) {
    const event = row.event;
    if (event.type !== AssistantEventType.Created || event.silo !== silo ||
        event.source !== EventSource.Lifecycle ||
        event.principal?.kind !== PrincipalKind.System ||
        event.principal.id !== computerLifecyclePrincipal ||
        !parseEventByType(event).success)
      break;
    const data = assistantCreatedDataSchema.parse(event.data);
    if (data.kind === AssistantKind.Personal && data.ownerId === memberId &&
        data.assistantId === assistantId)
      return { subject, position };
    break;
  }
  throw new Error('Welcome assistant unavailable');
}

/** Record the original welcome references without copying the private answer. */
function completionEvent(answer: EventEnvelope, start: EventEnvelope): EventEnvelope {
  const savedStart = welcomeStartedDataSchema.parse(start.data);
  const id = completionId(answer.silo, savedStart.memberId, answer.id);
  const event: EventEnvelope = {
    id, commandId: id, type: OnboardingEventType.Completed, source: EventSource.Ops,
    time: new Date().toISOString(), silo: answer.silo,
    subject: `personal-${savedStart.memberId}`,
    principal: { kind: PrincipalKind.System, id: welcomeCompletionPrincipal }, correlation: {},
    data: { schemaVersion: 1, memberId: savedStart.memberId,
      generation: savedStart.generation, welcomeId: savedStart.welcomeId,
      scriptVersion: savedStart.scriptVersion, variant: savedStart.variant,
      finalAnswerId: answer.id, confirmationRef: welcomeConfirmation },
  };
  if (!parseEventByType(event).success) throw new Error('Invalid welcome completion');
  return event;
}

/** Require the saved script, step and generation in their original order. */
function matchesFrozenAnswer(startRow: StoredEvent, answerRow: StoredEvent,
  trigger: EventEnvelope): boolean {
  const start = welcomeStartedDataSchema.parse(startRow.event.data);
  const answer = welcomeAnswerRecordedDataSchema.parse(trigger.data);
  const expectedStep = start.variant === WelcomeVariant.Assistant
    ? WelcomeStep.WeeklyHelp
    : WelcomeStep.Continue;
  return start.memberId === answer.memberId &&
    start.generation === answer.generation &&
    start.welcomeId === answer.welcomeId &&
    start.scriptVersion === answer.scriptVersion &&
    answer.stepId === expectedStep && answer.stepNumber === 1 &&
    answerRow.sequence > startRow.sequence;
}

/** Refuse changed delivery data and distinguish completed, stale and pending answers. */
function checkedIntent(trigger: EventEnvelope, rows: StoredEvent[]) {
  const welcome = currentWelcome(rows);
  if (welcome.answer?.event.id === trigger.id &&
      !isDeepStrictEqual(welcome.answer.event, trigger)) {
    throw new Error('Welcome intent differs from saved answer');
  }
  if (welcome.completed) {
    const saved = onboardingCompletedDataSchema.parse(welcome.completed.event.data);
    if (saved.finalAnswerId === trigger.id && welcome.answer &&
        isDeepStrictEqual(welcome.answer.event, trigger)) {
      return { status: 'completed' as const };
    }
    return { status: 'stale' as const };
  }
  if (!welcome.start || !welcome.answer ||
      !isDeepStrictEqual(welcome.answer.event, trigger) ||
      !parseEventByType(welcome.start.event).success ||
      !parseEventByType(welcome.answer.event).success) {
    return { status: 'stale' as const };
  }
  if (!matchesFrozenAnswer(welcome.start, welcome.answer, trigger)) {
    return { status: 'stale' as const };
  }
  return { status: 'pending' as const, start: welcome.start.event, position: rows.at(-1)!.sequence };
}

/** Find the original confirmation for this exact answer after a retry. */
async function savedCompletion(store: Store, subject: string, answerId: string) {
  const welcome = currentWelcome(await personalHistory(store, subject));
  const completed = welcome.completed;
  if (!completed) return undefined;
  const data = onboardingCompletedDataSchema.parse(completed.event.data);
  if (data.finalAnswerId !== answerId) return undefined;
  return { status: 'completed' as const, eventId: completed.event.id,
    commandId: completed.event.commandId, time: completed.event.time,
    position: completed.sequence };
}

/** Use the assignment saved at the start even if provisioning has since finished. */
async function checkedAssistantSubject(store: Store, trigger: EventEnvelope,
  memberId: string, startEvent: EventEnvelope) {
  const start = welcomeStartedDataSchema.parse(startEvent.data);
  if (start.variant === 'assistant') {
    if (!start.assistantId) throw new Error('Welcome assistant unavailable');
    return checkAssistant(store, trigger.silo, memberId, start.assistantId);
  }
  if (start.assistantId || start.assignmentStatus === 'assigned') {
    throw new Error('Invalid welcome assignment');
  }
  return undefined;
}

/** Recover a matching completion if a concurrent append succeeds or its reply is lost. */
async function appendCompletion(store: Store, trigger: EventEnvelope,
  event: EventEnvelope, position: number, deadline: number,
  checkAccess: () => Promise<void>) {
  try {
    const result = await store.append({ event, expectedSequence: position,
      deadline, historyChecked: true, checkAccess });
    if (result.status === 'appended') {
      const saved = await savedCompletion(store, event.subject, trigger.id);
      if (saved) return saved;
      throw new Error('Welcome completion result unavailable');
    }
    if (result.status !== 'conflict') throw new Error('Welcome completion unavailable');
  } catch (error) {
    const saved = await savedCompletion(store, event.subject, trigger.id);
    if (saved?.eventId === event.id) return saved;
    throw error;
  }
  const saved = await savedCompletion(store, event.subject, trigger.id);
  if (saved?.eventId === event.id) return saved;
  const latest = currentWelcome(await personalHistory(store, event.subject));
  if (!latest.start) return { status: 'stale' as const };
  throw new Error('Welcome completion conflict');
}

/** Recheck membership and the saved assignment before confirming a pending answer. */
async function completeWelcome(store: Store, trigger: EventEnvelope) {
  if (trigger.type !== OnboardingEventType.WelcomeAnswerRecorded ||
      !parseEventByType(trigger).success)
    throw new Error('Invalid welcome intent');
  const answer = welcomeAnswerRecordedDataSchema.parse(trigger.data);
  const rows = await personalHistory(store, `personal-${answer.memberId}`);
  const intent = checkedIntent(trigger, rows);
  if (intent.status === 'completed') {
    return savedCompletion(store, trigger.subject, trigger.id);
  }
  if (intent.status === 'stale') return { status: 'stale' as const };
  const assistantSubject = await checkedAssistantSubject(store, trigger,
    answer.memberId, intent.start);
  const subjects = [`member-${answer.memberId}`];
  if (assistantSubject) subjects.push(assistantSubject.subject);
  const fresh = await authorityFence(store, performance.now(), subjects);
  if (assistantSubject) {
    const position = await store.head(assistantSubject.subject, fresh.deadline);
    if (position !== assistantSubject.position) throw new Error('Welcome assignment changed');
  }
  const membership = await currentMembership(store, trigger.silo, answer.memberId,
    undefined, fresh.deadline);
  if (!membership.role) return { status: 'paused' as const };
  await fresh();
  const event = completionEvent(trigger, intent.start);
  return appendCompletion(store, trigger, event, intent.position, fresh.deadline, fresh);
}

/** Register the reaction that confirms a saved welcome answer. */
export function welcomeCompletionHandler(store: Store) {
  /** Wait for completion checks to finish before the queue records delivery. */
  async function handle(event: EventEnvelope): Promise<void> {
    await completeWelcome(store, event);
  }
  return registerHandler(welcomeCompletionQueue, handle);
}
