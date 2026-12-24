import { isSignal } from '@angular/core';
import { assert, it, vi } from 'vitest';
import { SurveyStore } from './survey.store';

function createSurveyStore()
{
  const navigate = vi.fn<(url: string) => void>();
  const focus = vi.fn<() => void>();
  return new SurveyStore(navigate, focus);
}

function checkSurveySignals()
{
  const store = createSurveyStore();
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
    assert.strictEqual(isSignal(field), true);
    assert.notProperty(field, 'set');
    assert.notProperty(field, 'update');
  }
}

function keepDraftsSeparate()
{
  const first = createSurveyStore();
  const second = createSurveyStore();
  first.nameDraft.prefill('Sam');
  first.work.changeDescription('Plan lessons');
  first.choices.chooseTone('warm');
  assert.strictEqual(first.nameDraft.name(), 'Sam');
  assert.strictEqual(first.work.description(), 'Plan lessons');
  assert.strictEqual(second.work.description(), '');
  assert.strictEqual(first.choices.tone(), 'warm');
  assert.strictEqual(second.nameDraft.name(), '');
  assert.strictEqual(second.choices.tone(), 'direct');
}

it('exposes read-only survey and draft signals to the template', checkSurveySignals);
it('keeps each visit’s drafts separate', keepDraftsSeparate);
