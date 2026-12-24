import { SurveyNameStore } from './survey-name.store';

function restoreWithNoPronouns()
{
  const draft = new SurveyNameStore();
  const saved = { step: 1, preferredName: 'Alex', pronouns: null };
  draft.restore(saved);

  expect(draft.name()).toBe('Alex');
  expect(draft.pronouns()).toBe('');
  expect(draft.checkedAnswers()).toEqual(saved);
}

function retainTypedNameUntilSignOut()
{
  const draft = new SurveyNameStore();
  draft.changeName('Taylor');
  draft.prefill('Alex');

  expect(draft.name()).toBe('Taylor');
  draft.clear();
  expect(draft.name()).toBe('');
  draft.prefill('Sam');
  expect(draft.name()).toBe('Sam');
}

it('restores a saved name and sends omitted pronouns as null', restoreWithNoPronouns);
it('keeps an edit when sign-in details arrive late and clears it on sign-out', retainTypedNameUntilSignOut);
