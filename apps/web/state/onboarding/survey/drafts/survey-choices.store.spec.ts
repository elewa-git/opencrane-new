import { assert, it } from 'vitest';
import type { TaskAnswers } from '@opencrane/protocol-agents-survey/types';
import { sameTaskAnswers, SurveyChoicesStore } from './survey-choices.store';

/** A malformed task list must not discard a valid earlier style answer. */
function restoreRecognisedChoices()
{
  const choices = new SurveyChoicesStore();
  const style = { step: 3, tone: 'warm', length: 'detailed', citations: false };
  const tasks: TaskAnswers = { step: 4, tasks: ['summarise_meetings'], ownTask: 'Check notes' };
  const previous = [{ answers: { step: 1 } }, { answers: { step: 2 } }, { answers: style }];
  const saved = [...previous, { answers: tasks }];
  choices.restore(saved);
  assert.deepEqual(choices.styleAnswers(), style);
  assert.deepEqual(choices.checkedTaskAnswers(), tasks);

  const unsupported = { ...tasks, tasks: ['unsupported'] };
  const invalid = [...previous, { answers: unsupported }];
  choices.restore(invalid);
  assert.deepEqual(choices.styleAnswers(), style);
  const empty: TaskAnswers = { step: 4, tasks: [], ownTask: null };
  assert.deepEqual(choices.checkedTaskAnswers(), empty);
}

function compareTaskSelections()
{
  const saved: TaskAnswers = {
    step: 4, tasks: ['draft_documents', 'summarise_meetings'], ownTask: 'Check notes',
  };
  const reordered: TaskAnswers = { ...saved, tasks: ['summarise_meetings', 'draft_documents'] };
  assert.strictEqual(sameTaskAnswers(saved, reordered), true);
  const withoutTask = { ...reordered, ownTask: null };
  assert.strictEqual(sameTaskAnswers(saved, withoutTask), false);
}

it('retains the saved style when a task is unfamiliar', restoreRecognisedChoices);
it('ignores task order but notices a removed custom task', compareTaskSelections);
