import type { TaskAnswers } from '@opencrane/protocol';
import { sameTaskAnswers, SurveyChoices } from './survey-choices.store';

function restoreRecognisedChoices() {
  const choices = new SurveyChoices();
  const style = { step: 3, tone: 'warm', length: 'detailed', citations: false };
  const tasks = { step: 4, tasks: ['summarise_meetings'], ownTask: 'Check notes' };
  choices.restore([{ answers: {} }, { answers: {} }, { answers: style }, { answers: tasks }]);
  expect(choices.styleAnswers()).toEqual(style);
  expect(choices.checkedTaskAnswers()).toEqual(tasks);

  const unknown = { ...tasks, tasks: ['unknown'] };
  choices.restore([{ answers: {} }, { answers: {} }, { answers: style }, { answers: unknown }]);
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
