import { assert, it } from 'vitest';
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

// Keep these wire examples independent of the validator's choices.
const example = {
  save: 'save_step',
  revise: 'revise',
  approve: 'approve',
  restart: 'restart',
  skip: 'skip',
  generate: 'generate',
  replace: 'replace',
  edit: 'edit',
  confirmed: 'confirmed',
  uncertain: 'unknown',
} as const;

const name: NameAnswers = { step: 1, preferredName: 'Jo', pronouns: null };
const work: WorkAnswers = { step: 2, workDescription: 'Teaching', groupIds: ['school'] };
const style: StyleAnswers = { step: 3, tone: 'warm', length: 'brief', citations: true };
const tasks: TaskAnswers = { step: 4, tasks: ['summarise_meetings'], ownTask: null };

/** Preserve the five operations accepted by the handler, including both ways to revise. */
function checkSurveyCommands(): void
{
  const common = { commandId: 'command-one', generation: 2, expectedPosition: 8 };
  const save = { ...common, operation: example.save, answers: work };
  const generate = { ...common, operation: example.revise, mode: example.generate };
  const approve = { ...common, operation: example.approve, revision: 3, revisionId: 'revision-three' };
  const commands = [
    save, { ...save, answers: name }, { ...save, answers: style }, { ...save, answers: tasks },
    { ...common, operation: example.restart }, { ...common, operation: example.skip },
    generate, { ...generate, mode: example.replace, replacement: 'Write clearly.' }, approve,
  ];
  for (const body of commands)
    assert.deepEqual(surveyCommandSchema.parse(body), body);
  const repeatedGroup = { ...work, groupIds: ['school', 'school'] };
  const invalid = [
    { ...save, answers: repeatedGroup }, { ...save, expectedPosition: -1 },
    { ...common, operation: example.skip, answers: name }, { ...generate, mode: example.edit },
    { ...approve, revision: 0 }, { ...approve, revisionId: 'three *' },
  ];
  for (const body of invalid)
    assert.isFalse(surveyCommandSchema.safeParse(body).success);
}

it('checks each survey and persona command against its operation', checkSurveyCommands);

function readSavedAnswers()
{
  assert.deepEqual(savedName.parse(name), name);
  assert.deepEqual(savedWork.parse(work), work);
  assert.deepEqual(savedStyle.parse(style), style);
  assert.deepEqual(savedTasks.parse(tasks), tasks);
}

function checkStepNumbers()
{
  assert.isFalse(savedName.safeParse({ ...name, step: 2 }).success);
  assert.isFalse(savedWork.safeParse({ ...work, step: 3 }).success);
  assert.isFalse(savedStyle.safeParse({ ...style, step: 4 }).success);
  assert.isFalse(savedTasks.safeParse({ ...tasks, step: 1 }).success);
}

function requireNullableFields()
{
  const missingPronouns = { step: 1, preferredName: 'Jo' };
  const missingOwnTask = { step: 4, tasks: [] };
  assert.isFalse(savedName.safeParse(missingPronouns).success);
  assert.isFalse(savedTasks.safeParse(missingOwnTask).success);
}

function rejectUnknownChoices()
{
  assert.isFalse(savedWork.safeParse({ ...work, groupIds: [1] }).success);
  assert.isFalse(savedStyle.safeParse({ ...style, tone: 'urgent' }).success);
  assert.isFalse(savedStyle.safeParse({ ...style, citations: 'true' }).success);
  assert.isFalse(savedTasks.safeParse({ ...tasks, tasks: ['other'] }).success);
}

function keepSupportedFields()
{
  const extendedName = { ...name, futureField: true };
  assert.deepEqual(savedName.parse(extendedName), name);
}

it('reads all four survey answers through the public Protocol package', readSavedAnswers);
it('rejects an answer marked with another step number', checkStepNumbers);
it('requires omitted pronouns and custom tasks to be recorded as null', requireNullableFields);
it('rejects malformed group IDs and unsupported choices', rejectUnknownChoices);
it('keeps the known answer when the server adds an unfamiliar field', keepSupportedFields);

// Keep this reply independent of the commands that create a new answer.
const progressExample = { survey: 'survey', skip: 'skip' } as const;
const restoredName: NameAnswers = { step: 1, preferredName: 'Jo', pronouns: null };
const progress: Progress = {
  state: progressExample.survey,
  allowedActions: [progressExample.skip],
  survey: {
    generation: 1, position: 1, nextStep: 2,
    steps: [{ time: '2026-10-14T09:30:00.000Z', answers: { ...restoredName } }],
  },
};

function preserveStepDetails()
{
  const parsed = progressSchema.parse(progress);
  assert.deepEqual(parsed.survey.steps[0]?.answers, restoredName);
  assert.deepEqual(parsed.allowedActions, [progressExample.skip]);
}

function rejectInvalidProgress()
{
  const survey = progress.survey;
  const badPosition = { ...survey, position: -1 };
  const badGeneration = { ...survey, generation: 0 };
  const badStep = { ...survey, nextStep: 5 };
  const badTime = { ...survey, steps: [{ time: 'unknown', answers: restoredName }] };
  for (const invalid of [badPosition, badGeneration, badStep, badTime]) {
    assert.isFalse(progressSchema.safeParse({ ...progress, survey: invalid }).success);
  }
}

it('keeps each answer intact for the individual step checks', preserveStepDetails);
it('rejects invalid survey positions, steps and times', rejectInvalidProgress);

function distinguishMissingIdentity()
{
  const signedOut = { authenticated: false, user: null };
  const withoutName = { authenticated: true, user: {} };
  assert.deepEqual(sessionIdentitySchema.parse(signedOut), signedOut);
  assert.deepEqual(sessionIdentitySchema.parse(withoutName), withoutName);
  assert.isFalse(sessionIdentitySchema.safeParse({ authenticated: true }).success);
}

function distinguishUncertainSave()
{
  const confirmed = { status: example.confirmed };
  const uncertain = { status: example.uncertain };
  assert.deepEqual(surveyReceiptSchema.parse(confirmed), confirmed);
  assert.isFalse(surveyReceiptSchema.safeParse({}).success);
  assert.isFalse(unknownSurveyStatusSchema.safeParse(confirmed).success);
  assert.deepEqual(unknownSurveyStatusSchema.parse(uncertain), uncertain);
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
  assert.deepEqual(checked.survey.steps[0]?.answers, { step: 1 });
}

it('keeps only the step number when an answer cannot be restored', stripsUnusableAnswer);

// The fixtures deliberately spell the wire values independently of the application.
const savedStates = [
  'not_started', progressExample.survey, 'review', 'welcome_active', 'completion_pending', 'completed',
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
