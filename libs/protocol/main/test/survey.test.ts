import { expect, it } from 'vitest';
import {
  savedName, savedWork, savedStyle, savedTasks,
  type NameAnswers, type WorkAnswers, type StyleAnswers, type TaskAnswers,
} from '../src/index.ts';

const name: NameAnswers = { step: 1, preferredName: 'Jo', pronouns: null };
const work: WorkAnswers = { step: 2, workDescription: 'Teaching', groupIds: ['school'] };
const style: StyleAnswers = { step: 3, tone: 'warm', length: 'brief', citations: true };
const tasks: TaskAnswers = { step: 4, tasks: ['summarise_meetings'], ownTask: null };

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
