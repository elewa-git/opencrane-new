import { assert, it } from 'vitest';
import { surveyCommandSchema } from '@opencrane/protocol-agents-survey/commands';
import {
  surveyReceiptSchema, unknownSurveyStatusSchema, savedName, savedWork, savedStyle, savedTasks,
} from '@opencrane/protocol-agents-survey';
import type {
  NameAnswers, WorkAnswers, StyleAnswers, TaskAnswers,
} from '@opencrane/protocol-agents-survey/types';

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

function distinguishUncertainSave()
{
  const confirmed = { status: example.confirmed };
  const uncertain = { status: example.uncertain };
  assert.deepEqual(surveyReceiptSchema.parse(confirmed), confirmed);
  assert.isFalse(surveyReceiptSchema.safeParse({}).success);
  assert.isFalse(unknownSurveyStatusSchema.safeParse(confirmed).success);
  assert.deepEqual(unknownSurveyStatusSchema.parse(uncertain), uncertain);
}

it('distinguishes an uncertain survey response from a confirmed receipt', distinguishUncertainSave);
