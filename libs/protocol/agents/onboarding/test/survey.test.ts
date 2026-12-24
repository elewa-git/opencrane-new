import { assert, expect, it } from 'vitest';
import { sessionIdentitySchema } from '@opencrane/protocol-identity-sessions';
import { surveyCommandSchema } from '@opencrane/protocol-agents-survey/commands';
import {
  surveyReceiptSchema, unknownSurveyStatusSchema, savedName, savedWork, savedStyle, savedTasks,
} from '@opencrane/protocol-agents-survey';
import type {
  NameAnswers, WorkAnswers, StyleAnswers, TaskAnswers,
} from '@opencrane/protocol-agents-survey/types';
import { progressSchema } from '@opencrane/protocol-agents-onboarding/progress';
import type { Progress } from '@opencrane/protocol-agents-onboarding/types';

const name: NameAnswers = { step: 1, preferredName: 'Jo', pronouns: null };
const work: WorkAnswers = { step: 2, workDescription: 'Teaching', groupIds: ['school'] };
const style: StyleAnswers = { step: 3, tone: 'warm', length: 'brief', citations: true };
const tasks: TaskAnswers = { step: 4, tasks: ['summarise_meetings'], ownTask: null };

/** Preserve the five operations accepted by the handler, including both ways to revise. */
function checkSurveyCommands(): void
{
  const common = { commandId: 'command-one', generation: 2, expectedPosition: 8 };
  const save = { ...common, operation: 'save_step', answers: work };
  const generate = { ...common, operation: 'revise', mode: 'generate' };
  const approve = { ...common, operation: 'approve', revision: 3, revisionId: 'revision-three' };
  const commands = [
    save, { ...save, answers: name }, { ...save, answers: style }, { ...save, answers: tasks },
    { ...common, operation: 'restart' }, { ...common, operation: 'skip' },
    generate, { ...generate, mode: 'replace', replacement: 'Write clearly.' }, approve,
  ];
  for (const body of commands)
    expect(surveyCommandSchema.parse(body)).toEqual(body);
  const repeatedGroup = { ...work, groupIds: ['school', 'school'] };
  const invalid = [
    { ...save, answers: repeatedGroup }, { ...save, expectedPosition: -1 },
    { ...common, operation: 'skip', answers: name }, { ...generate, mode: 'edit' },
    { ...approve, revision: 0 }, { ...approve, revisionId: 'three *' },
  ];
  for (const body of invalid)
    expect(surveyCommandSchema.safeParse(body).success).toBe(false);
}

it('checks each survey and persona command against its operation', checkSurveyCommands);

function readSavedAnswers() {
  expect(savedName.parse(name)).toEqual(name);
  expect(savedWork.parse(work)).toEqual(work);
  expect(savedStyle.parse(style)).toEqual(style);
  expect(savedTasks.parse(tasks)).toEqual(tasks);
}

function checkStepNumbers() {
  expect(savedName.safeParse({ ...name, step: 2 }).success).toBe(false);
  expect(savedWork.safeParse({ ...work, step: 3 }).success).toBe(false);
  expect(savedStyle.safeParse({ ...style, step: 4 }).success).toBe(false);
  expect(savedTasks.safeParse({ ...tasks, step: 1 }).success).toBe(false);
}

function requireNullableFields() {
  const missingPronouns = { step: 1, preferredName: 'Jo' };
  const missingOwnTask = { step: 4, tasks: [] };
  expect(savedName.safeParse(missingPronouns).success).toBe(false);
  expect(savedTasks.safeParse(missingOwnTask).success).toBe(false);
}

function rejectUnknownChoices() {
  expect(savedWork.safeParse({ ...work, groupIds: [1] }).success).toBe(false);
  expect(savedStyle.safeParse({ ...style, tone: 'urgent' }).success).toBe(false);
  expect(savedStyle.safeParse({ ...style, citations: 'true' }).success).toBe(false);
  expect(savedTasks.safeParse({ ...tasks, tasks: ['other'] }).success).toBe(false);
}

function keepSupportedFields() {
  const extendedName = { ...name, futureField: true };
  expect(savedName.parse(extendedName)).toEqual(name);
}

it('reads all four survey answers through the public Protocol package', readSavedAnswers);
it('rejects an answer marked with another step number', checkStepNumbers);
it('requires omitted pronouns and custom tasks to be recorded as null', requireNullableFields);
it('rejects malformed group IDs and unsupported choices', rejectUnknownChoices);
it('keeps the known answer when the server adds an unfamiliar field', keepSupportedFields);

const progress: Progress = {
  state: 'survey',
  allowedActions: ['skip'],
  survey: {
    generation: 1, position: 1, nextStep: 2,
    steps: [{ time: '2026-10-14T09:30:00.000Z', answers: { ...name } }],
  },
};

function preserveStepDetails() {
  const parsed = progressSchema.parse(progress);
  expect(parsed.survey.steps[0]?.answers).toEqual(name);
  expect(parsed.allowedActions).toEqual(['skip']);
}

function rejectInvalidProgress() {
  const survey = progress.survey;
  const badPosition = { ...survey, position: -1 };
  const badGeneration = { ...survey, generation: 0 };
  const badStep = { ...survey, nextStep: 5 };
  const badTime = { ...survey, steps: [{ time: 'unknown', answers: name }] };
  for (const invalid of [badPosition, badGeneration, badStep, badTime]) {
    expect(progressSchema.safeParse({ ...progress, survey: invalid }).success).toBe(false);
  }
}

it('keeps each answer intact for the individual step checks', preserveStepDetails);
it('rejects invalid survey positions, steps and times', rejectInvalidProgress);

function distinguishMissingIdentity() {
  const signedOut = { authenticated: false, user: null };
  const withoutName = { authenticated: true, user: {} };
  expect(sessionIdentitySchema.parse(signedOut)).toEqual(signedOut);
  expect(sessionIdentitySchema.parse(withoutName)).toEqual(withoutName);
  expect(sessionIdentitySchema.safeParse({ authenticated: true }).success).toBe(false);
}

function distinguishUncertainSave() {
  const confirmed = { status: 'confirmed' };
  const unknown = { status: 'unknown' };
  expect(surveyReceiptSchema.parse(confirmed)).toEqual(confirmed);
  expect(surveyReceiptSchema.safeParse({}).success).toBe(false);
  expect(unknownSurveyStatusSchema.safeParse(confirmed).success).toBe(false);
  expect(unknownSurveyStatusSchema.parse(unknown)).toEqual(unknown);
}

it('distinguishes signing out from a missing name suggestion', distinguishMissingIdentity);
it('distinguishes an uncertain survey response from a confirmed receipt', distinguishUncertainSave);

/** Keep a damaged answer out of the draft while preserving its saved position. */
function stripsUnusableAnswer(): void
{
  const answers = { step: 1, preferredName: false, privateField: 'unrelated' };
  const saved = { time: '2026-10-14T09:30:00.000Z', answers };
  const survey = { ...progress.survey, steps: [saved] };
  const checked = progressSchema.parse({ ...progress, survey });
  expect(checked.survey.steps[0]?.answers).toEqual({ step: 1 });
}

it('keeps only the step number when an answer cannot be restored', stripsUnusableAnswer);

// The fixtures deliberately spell the wire values independently of the application.
const savedStates = [
  'not_started', 'survey', 'review', 'welcome_active', 'completion_pending', 'completed',
] as const;

/** Reopening a later part of setup must still expose the saved survey. */
function readState(state: string): void
{
  const reply = { ...progress, state };
  const checked = progressSchema.parse(reply);
  assert.equal(checked.state, state);
  assert.deepEqual(checked.survey, progress.survey);
}

it.each(savedStates)('reads survey answers when progress is %s', readState);
