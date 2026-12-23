import { SurveyName } from '../../src/app/features/agents/welcome/survey-name';

describe('Survey name draft', () => {
  it('restores a saved name and sends omitted pronouns as null', () => {
    const draft = new SurveyName();
    const saved = { step: 1, preferredName: 'Alex', pronouns: null };
    draft.restore(saved);

    expect(draft.name()).toBe('Alex');
    expect(draft.pronouns()).toBe('');
    expect(draft.checkedAnswers()).toEqual(saved);
  });

  it('keeps an edit when sign-in details arrive late and clears it on sign-out', () => {
    const draft = new SurveyName();
    const field = document.createElement('input');
    field.value = 'Taylor';
    field.addEventListener('input', draft.changeName.bind(draft));
    field.dispatchEvent(new Event('input'));
    draft.prefill('Alex');

    expect(draft.name()).toBe('Taylor');
    draft.clear();
    expect(draft.name()).toBe('');
    draft.prefill('Sam');
    expect(draft.name()).toBe('Sam');
  });
});
