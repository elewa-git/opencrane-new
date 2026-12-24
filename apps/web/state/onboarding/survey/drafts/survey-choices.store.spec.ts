import type { TaskAnswers } from '@opencrane/protocol';
import { sameTaskAnswers, SurveyChoices } from './survey-choices.store';

/** A malformed task list must not discard a valid earlier style answer. */
function restoreRecognisedChoices()
{
  const choices = new SurveyChoices();
  const style = { step: 3, tone: 'warm', length: 'detailed', citations: false };
  const tasks = { step: 4, tasks: ['summarise_meetings'], ownTask: 'Check notes' };
  const previous = [{ answers: { step: 1 } }, { answers: { step: 2 } }, { answers: style }];
  const saved = [...previous, { answers: tasks }];
  choices.restore(saved);
  expect(choices.styleAnswers()).toEqual(style);
  expect(choices.checkedTaskAnswers()).toEqual(tasks);

  const unsupported = { ...tasks, tasks: ['unsupported'] };
  const invalid = [...previous, { answers: unsupported }];
  choices.restore(invalid);
  expect(choices.styleAnswers()).toEqual(style);
  expect(choices.checkedTaskAnswers()).toEqual({ step: 4, tasks: [], ownTask: null });
}

function compareTaskSelections() {
  const saved: TaskAnswers = {
    step: 4, tasks: ['draft_documents', 'summarise_meetings'], ownTask: 'Check notes',
  };
  const reordered: TaskAnswers = { ...saved, tasks: ['summarise_meetings', 'draft_documents'] };
  expect(sameTaskAnswers(saved, reordered)).toBe(true);
  expect(sameTaskAnswers(saved, { ...reordered, ownTask: null })).toBe(false);
}

describe('Survey choices', () => {
  it('retains the saved style when a task is unfamiliar', restoreRecognisedChoices);
  it('ignores task order but notices a removed custom task', compareTaskSelections);
});
