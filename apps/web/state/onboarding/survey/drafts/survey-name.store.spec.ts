import { assert, it } from 'vitest';
import { SurveyNameStore } from './survey-name.store';

function restoreWithNoPronouns()
{
  const draft = new SurveyNameStore();
  const saved = { step: 1 as const, preferredName: 'Alex', pronouns: null };
  draft.restore(saved);

  assert.strictEqual(draft.name(), 'Alex');
  assert.strictEqual(draft.pronouns(), '');
  assert.deepEqual(draft.checkedAnswers(), saved);
}

function retainTypedNameUntilSignOut()
{
  const draft = new SurveyNameStore();
  draft.changeName('Taylor');
  draft.prefill('Alex');

  assert.strictEqual(draft.name(), 'Taylor');
  draft.clear();
  assert.strictEqual(draft.name(), '');
  draft.prefill('Sam');
  assert.strictEqual(draft.name(), 'Sam');
}

it('restores a saved name and sends omitted pronouns as null', restoreWithNoPronouns);
it('keeps an edit when sign-in details arrive late and clears it on sign-out', retainTypedNameUntilSignOut);
