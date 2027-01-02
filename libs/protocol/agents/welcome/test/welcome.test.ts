/** @file Check the welcome dialogue, saved replies and commands using independently written examples. */

import { assert, it } from 'vitest';
import {
  savedWelcomeSchema, welcomeProgressSchema, welcomeReceiptSchema, welcomeArchiveReceiptSchema,
  welcomeArchiveCommandSchema,
} from '@opencrane/protocol-agents-welcome';
import { welcomeCommandSchema } from '@opencrane/protocol-agents-welcome/commands';
import type { WelcomeArchiveCommand } from '@opencrane/protocol-agents-welcome/types';

// Keep the examples independent of the production validators.
const wire = {
  Confirmed: 'confirmed',
  Started: 'onboarding.welcome_started',
  Answered: 'onboarding.welcome_answer_recorded',
  Archived: 'onboarding.welcome_archive_set',
  Pending: 'completion_pending',
  NotStarted: 'not_started',
  Active: 'welcome_active',
  Script: 'welcome-v1',
  DifferentScript: 'different',
  WeeklyHelp: 'weekly_help',
  WithAssistant: 'assistant',
  NoAssistant: 'no_assistant',
  Assigned: 'assigned',
  Start: 'start',
  Answer: 'answer',
  Archive: 'archive',
} as const;

const saved = {
  status: wire.Active, welcomeId: 'welcome-one', scriptVersion: wire.Script,
  variant: wire.WithAssistant, assignmentStatus: wire.Assigned, position: 3, answered: 0,
  nextStep: wire.WeeklyHelp, question: 'What would help?', answer: null,
  startedAt: '2026-10-26T16:12:00Z', completedAt: null,
} as const;
const survey = { generation: 3, position: 7, steps: [
    { answers: { step: 1 } }, { answers: { step: 2 } },
    { answers: { step: 3 } }, { answers: { step: 4 } },
  ] };

function readWelcome(): void
{
  const first = {
    status: wire.NotStarted, nextStep: null, answered: 0,
    assistantAssigned: false, requiredStep: null,
  } as const;
  assert.deepEqual(savedWelcomeSchema.parse(first), first);
  assert.deepEqual(savedWelcomeSchema.parse(saved), saved);
  const unknownScript = { ...saved, scriptVersion: wire.DifferentScript };
  assert.isFalse(savedWelcomeSchema.safeParse(unknownScript).success);
  const broken = { ...saved, generation: 0 };
  assert.isFalse(savedWelcomeSchema.safeParse(broken).success);
}

function checkProgress(): void
{
  const approval = { revision: 2, revisionId: 'r2' };
  const approved = { survey, approval };
  assert.deepEqual(welcomeProgressSchema.parse(approved), approved);
  const skipped = { survey, approval: null };
  assert.deepEqual(welcomeProgressSchema.parse(skipped), skipped);
  const missingApproval = { survey };
  assert.isFalse(welcomeProgressSchema.safeParse(missingApproval).success);
}

function checkReceipts(): void
{
  const confirmed = { status: wire.Confirmed, commandId: 'command-one' };
  const started = { ...confirmed, operation: wire.Started };
  const answer = {
    ...confirmed, operation: wire.Answered, status: wire.Pending,
  };
  assert.deepEqual(welcomeReceiptSchema.parse(started), started);
  assert.deepEqual(welcomeReceiptSchema.parse(answer), answer);
  const command: WelcomeArchiveCommand = {
    commandId: confirmed.commandId, welcomeId: saved.welcomeId,
    archived: true, expectedArchivePosition: 1,
  };
  const archived = {
    ...confirmed, operation: wire.Archived,
    position: command.expectedArchivePosition + 1,
  };
  assert.deepEqual(welcomeArchiveReceiptSchema.parse(archived), archived);
  assert.isFalse(welcomeReceiptSchema.safeParse(archived).success);
  assert.isFalse(welcomeArchiveReceiptSchema.safeParse(answer).success);
  const invalid = { ...archived, position: 0 };
  assert.isFalse(welcomeArchiveReceiptSchema.safeParse(invalid).success);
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
  assert.isFalse(welcomeProgressSchema.safeParse(repeated).success);
  const invalid = { ...survey, steps: [null] };
  const missingStep = { survey: invalid, approval: null };
  assert.isFalse(welcomeProgressSchema.safeParse(missingStep).success);
}

it('rejects repeated or missing survey steps in a welcome summary', refusesIncompleteSteps);

const command = {
  commandId: 'command-one', generation: 1, expectedPosition: 0, scriptVersion: wire.Script,
};

/** Keep approval details on starts and answers on the saved question. */
function checkWelcomeCommands(): void
{
  const start = { ...command, operation: wire.Start, variant: wire.NoAssistant };
  const assigned = { ...start, variant: wire.WithAssistant, revision: 3, revisionId: 'revision-one' };
  const answer = { ...command, operation: wire.Answer, stepId: wire.WeeklyHelp, stepNumber: 1,
    welcomeId: 'welcome-one', answer: 'Help with my week' } as const;
  assert.deepEqual(welcomeCommandSchema.parse(start), start);
  assert.deepEqual(welcomeCommandSchema.parse(assigned), assigned);
  assert.deepEqual(welcomeCommandSchema.parse(answer), answer);
  const invalid = [
    { ...start, commandId: 'invalid id' }, { ...start, generation: 0 },
    { ...assigned, revision: 0 }, { ...start, operation: wire.Archive },
    { ...start, answer: 'unexpected' }, { ...answer, stepNumber: 2 },
    { ...answer, answer: '' }, { ...answer, revision: 1 },
  ];
  for (const body of invalid)
    assert.isFalse(welcomeCommandSchema.safeParse(body).success);
}

/** Archive retries must include the last position seen for this welcome. */
function checkArchiveCommands(): void
{
  const archive: WelcomeArchiveCommand = {
    commandId: 'command-one', welcomeId: 'welcome-one', archived: true, expectedArchivePosition: 0,
  };
  assert.deepEqual(welcomeArchiveCommandSchema.parse(archive), archive);
  const negative = { ...archive, expectedArchivePosition: -1 };
  const extra = { ...archive, operation: wire.Start };
  assert.isFalse(welcomeArchiveCommandSchema.safeParse(negative).success);
  assert.isFalse(welcomeArchiveCommandSchema.safeParse(extra).success);
}

it('checks the fields for starting a welcome and answering its question', checkWelcomeCommands);
it('checks the expected position of an archive command', checkArchiveCommands);

// Keep these response examples independent of the request validator.
const alternateWelcome = {
  Variant: wire.NoAssistant,
  Continue: 'continue_to_workspace',
  OtherVariant: 'other',
  Unsupported: 'unrecognised',
} as const;

/** A saved welcome can contain either supported question, or none after the answer. */
function checkReturnedQuestion(): void
{
  const alternate = {
    ...saved, variant: alternateWelcome.Variant, nextStep: alternateWelcome.Continue,
  };
  const finished = { ...alternate, nextStep: null };
  const checked = savedWelcomeSchema.parse(alternate);
  const answered = savedWelcomeSchema.parse(finished);
  assert.deepEqual(checked, alternate);
  assert.deepEqual(answered, finished);
  const otherVariant = { ...alternate, variant: alternateWelcome.OtherVariant };
  const otherStep = { ...alternate, nextStep: alternateWelcome.Unsupported };
  const variantResult = savedWelcomeSchema.safeParse(otherVariant);
  const stepResult = savedWelcomeSchema.safeParse(otherStep);
  assert.isFalse(variantResult.success);
  assert.isFalse(stepResult.success);
}

it('reads both welcome variants and rejects unfamiliar steps', checkReturnedQuestion);
