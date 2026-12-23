import { expect, it } from 'vitest';
import {
  savedWelcomeSchema, welcomeProgressSchema, welcomeReceiptSchema,
  welcomeArchiveReceiptSchema, type WelcomeArchiveCommand,
} from '../src/index.ts';

const saved = {
  status: 'welcome_active', welcomeId: 'welcome-one', scriptVersion: 'welcome-v1',
  variant: 'assistant', assignmentStatus: 'assigned', position: 3, answered: 0,
  nextStep: 'weekly_help', question: 'What would help?', answer: null,
  startedAt: '2026-10-26T16:12:00Z', completedAt: null,
};
const survey = { generation: 3, position: 7, steps: [
    { answers: { step: 1 } }, { answers: { step: 2 } },
    { answers: { step: 3 } }, { answers: { step: 4 } },
  ] };

function readWelcome() {
  const first = {
    status: 'not_started', nextStep: null, answered: 0,
    assistantAssigned: false, requiredStep: null,
  };
  expect(savedWelcomeSchema.parse(first)).toEqual(first);
  expect(savedWelcomeSchema.parse(saved)).toEqual(saved);
  const unknownScript = { ...saved, scriptVersion: 'different' };
  expect(savedWelcomeSchema.safeParse(unknownScript).success).toBe(false);
  const broken = { ...saved, generation: 0 };
  expect(savedWelcomeSchema.safeParse(broken).success).toBe(false);
}

function checkProgress() {
  const approval = { revision: 2, revisionId: 'r2' };
  const approved = { survey, approval };
  expect(welcomeProgressSchema.parse(approved)).toEqual(approved);
  const skipped = { survey, approval: null };
  expect(welcomeProgressSchema.parse(skipped)).toEqual(skipped);
  expect(welcomeProgressSchema.safeParse({ survey }).success).toBe(false);
}

function checkReceipts() {
  const confirmed = { status: 'confirmed', commandId: 'command-one' };
  const started = { ...confirmed, operation: 'onboarding.welcome_started' };
  const answer = {
    ...confirmed, operation: 'onboarding.welcome_answer_recorded', status: 'completion_pending',
  };
  expect(welcomeReceiptSchema.parse(started)).toEqual(started);
  expect(welcomeReceiptSchema.parse(answer)).toEqual(answer);
  const command: WelcomeArchiveCommand = {
    commandId: confirmed.commandId, welcomeId: saved.welcomeId,
    archived: true, expectedArchivePosition: 1,
  };
  const archived = {
    ...confirmed, operation: 'onboarding.welcome_archive_set',
    position: command.expectedArchivePosition + 1,
  };
  expect(welcomeArchiveReceiptSchema.parse(archived)).toEqual(archived);
  expect(welcomeReceiptSchema.safeParse(archived).success).toBe(false);
  expect(welcomeArchiveReceiptSchema.safeParse(answer).success).toBe(false);
  const invalid = { ...archived, position: 0 };
  expect(welcomeArchiveReceiptSchema.safeParse(invalid).success).toBe(false);
}

it('reads the saved welcome even before a survey generation was recorded', readWelcome);
it('accepts welcome progress without saved answers or approval time', checkProgress);
it('separates archive confirmation from starting or answering a welcome', checkReceipts);

/** Counting repeated or missing answers could open welcome before the fourth step. */
function refusesIncompleteSteps(): void
{
  const first = { answers: { step: 1 } };
  const fourCopies = { ...survey, steps: [first, first, first, first] };
  const repeated = { survey: fourCopies, approval: null };
  expect(welcomeProgressSchema.safeParse(repeated).success).toBe(false);
  const invalid = { ...survey, steps: [null] };
  expect(welcomeProgressSchema.safeParse({ survey: invalid, approval: null }).success).toBe(false);
}

it('rejects repeated or missing survey steps in a welcome summary', refusesIncompleteSteps);
