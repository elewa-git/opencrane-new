import { assert, expect, it } from 'vitest';
import {
  savedWelcomeSchema, welcomeProgressSchema, welcomeReceiptSchema, welcomeArchiveReceiptSchema,
  welcomeArchiveCommandSchema,
} from '@opencrane/protocol-agents-welcome';
import { welcomeCommandSchema } from '@opencrane/protocol-agents-welcome/commands';
import type { WelcomeArchiveCommand } from '@opencrane/protocol-agents-welcome/types';

const saved = {
  status: 'welcome_active', welcomeId: 'welcome-one', scriptVersion: 'welcome-v1',
  variant: 'assistant', assignmentStatus: 'assigned', position: 3, answered: 0,
  nextStep: 'weekly_help', question: 'What would help?', answer: null,
  startedAt: '2026-10-26T16:12:00Z', completedAt: null,
} as const;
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

const command = {
  commandId: 'command-one', generation: 1, expectedPosition: 0, scriptVersion: 'welcome-v1',
};

/** Keep approval details on starts and answers on the saved question. */
function checkWelcomeCommands(): void
{
  const start = { ...command, operation: 'start', variant: 'no_assistant' };
  const assigned = { ...start, variant: 'assistant', revision: 3, revisionId: 'revision-one' };
  const answer = { ...command, operation: 'answer', stepId: 'weekly_help', stepNumber: 1,
    welcomeId: 'welcome-one', answer: 'Help with my week' };
  expect(welcomeCommandSchema.parse(start)).toEqual(start);
  expect(welcomeCommandSchema.parse(assigned)).toEqual(assigned);
  expect(welcomeCommandSchema.parse(answer)).toEqual(answer);
  const invalid = [
    { ...start, commandId: 'invalid id' }, { ...start, generation: 0 },
    { ...assigned, revision: 0 }, { ...start, operation: 'archive' },
    { ...start, answer: 'unexpected' }, { ...answer, stepNumber: 2 },
    { ...answer, answer: '' }, { ...answer, revision: 1 },
  ];
  for (const body of invalid)
    expect(welcomeCommandSchema.safeParse(body).success).toBe(false);
}

/** Archive retries must include the last position seen for this welcome. */
function checkArchiveCommands(): void
{
  const archive: WelcomeArchiveCommand = {
    commandId: 'command-one', welcomeId: 'welcome-one', archived: true, expectedArchivePosition: 0,
  };
  expect(welcomeArchiveCommandSchema.parse(archive)).toEqual(archive);
  const negative = { ...archive, expectedArchivePosition: -1 };
  const extra = { ...archive, operation: 'start' };
  expect(welcomeArchiveCommandSchema.safeParse(negative).success).toBe(false);
  expect(welcomeArchiveCommandSchema.safeParse(extra).success).toBe(false);
}

it('checks the fields for starting a welcome and answering its question', checkWelcomeCommands);
it('checks the expected position of an archive command', checkArchiveCommands);

// Keep these response examples independent of the request validator.
const alternateWelcome = {
  Variant: 'no_assistant',
  Step: 'continue_to_workspace',
  OtherVariant: 'other',
  OtherStep: 'unrecognised',
} as const;

/** A saved welcome can contain either supported question, or none after the answer. */
function checkReturnedQuestion(): void
{
  const alternate = {
    ...saved, variant: alternateWelcome.Variant, nextStep: alternateWelcome.Step,
  };
  const finished = { ...alternate, nextStep: null };
  const checked = savedWelcomeSchema.parse(alternate);
  const answered = savedWelcomeSchema.parse(finished);
  assert.deepEqual(checked, alternate);
  assert.deepEqual(answered, finished);
  const otherVariant = { ...alternate, variant: alternateWelcome.OtherVariant };
  const otherStep = { ...alternate, nextStep: alternateWelcome.OtherStep };
  const variantResult = savedWelcomeSchema.safeParse(otherVariant);
  const stepResult = savedWelcomeSchema.safeParse(otherStep);
  assert.isFalse(variantResult.success);
  assert.isFalse(stepResult.success);
}

it('reads both welcome variants and rejects unfamiliar steps', checkReturnedQuestion);
