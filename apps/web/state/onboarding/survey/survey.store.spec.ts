import { isSignal } from '@angular/core';
import { SurveyStore } from './survey.store';

function checkSurveySignals()
{
  const store = new SurveyStore(vi.fn(), vi.fn());
  const name = store.nameDraft;
  const choices = store.choices;
  const signals = [
    store.state, store.progress, store.currentStep, store.work.description,
    store.work.error, store.work.confirmation, store.work.groups, store.work.groupsState,
    store.work.hasMoreGroups, store.announcement, store.savedTime, store.formattedTime,
    store.stepLabel, store.work.currentGroupsChanged, store.recoveredName,
    name.name, name.pronouns, name.nameError, name.pronounsError,
    choices.tone, choices.length, choices.citations, choices.tasks, choices.ownTask,
    choices.ownTaskError, choices.laterAnswersConfirmation, choices.editingCompletedTasks,
  ];
  for (const field of signals) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

function keepDraftsSeparate()
{
  const first = new SurveyStore(vi.fn(), vi.fn());
  const second = new SurveyStore(vi.fn(), vi.fn());
  first.nameDraft.prefill('Sam');
  first.choices.chooseTone('warm');
  expect(first.nameDraft.name()).toBe('Sam');
  expect(first.choices.tone()).toBe('warm');
  expect(second.nameDraft.name()).toBe('');
  expect(second.choices.tone()).toBe('direct');
}

it('exposes read-only survey and draft signals to the template', checkSurveySignals);
it('keeps each visit’s drafts separate', keepDraftsSeparate);
