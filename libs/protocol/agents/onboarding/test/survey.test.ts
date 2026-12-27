import { assert, it } from 'vitest';
import type { NameAnswers } from '@opencrane/protocol-agents-survey/types';
import { progressSchema, surveySummarySchema } from '@opencrane/protocol-agents-onboarding/progress';
import type { Progress } from '@opencrane/protocol-agents-onboarding/types';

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

/** The review and chat screens need step numbers without private answers or times. */
function readStepNumbersOnly(): void
{
  const summary = surveySummarySchema.parse(progress.survey);
  const first = { answers: { step: 1 } };
  assert.deepEqual(summary, { generation: 1, position: 1, steps: [first] });
}

/** A damaged answer can be corrected only when its place in the survey is certain. */
function rejectAmbiguousSteps(): void
{
  const time = '2026-10-14T09:30:00.000Z';
  const first = { time, answers: restoredName };
  const third = { time, answers: { step: 3 } };
  const missing = { time, answers: {} };
  const invalid = [[first, first], [first, third], [third], [missing]];
  for (const steps of invalid)
  {
    const survey = { ...progress.survey, steps };
    const full = progressSchema.safeParse({ ...progress, survey });
    const summary = surveySummarySchema.safeParse(survey);
    assert.isFalse(full.success);
    assert.isFalse(summary.success);
  }
}

it('keeps private answers and times out of review and welcome summaries', readStepNumbersOnly);
it('rejects repeated, skipped or missing step numbers in both replies', rejectAmbiguousSteps);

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
