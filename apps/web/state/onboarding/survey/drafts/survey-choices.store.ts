/** @file Hold writing preferences and tasks until the member confirms them. */
import { signal } from '@angular/core';
import {
  savedStyle, savedTasks,
} from '@opencrane/protocol-agents-survey';
import type { StyleAnswers, TaskAnswers } from '@opencrane/protocol-agents-survey/types';
import type { Progress } from '@opencrane/protocol-agents-onboarding/progress';
import { ReplyLength, SurveyStep, SurveyTone } from '@opencrane/protocol-agents-survey/choices';
import { emptyDraft } from '../../onboarding.types';
import { checkedWorkDescription } from '../survey-work';

const taskLimit = 16;

/** Compare all writing preferences before deciding whether to save again. */
export function sameStyleAnswers(saved: StyleAnswers, current: StyleAnswers): boolean
{
  return saved.tone === current.tone && saved.length === current.length &&
    saved.citations === current.citations;
}

/** Compare the custom task and selected tasks regardless of selection order. */
export function sameTaskAnswers(saved: TaskAnswers, current: TaskAnswers): boolean
{
  if (saved.ownTask !== current.ownTask || saved.tasks.length !== current.tasks.length)
    return false;
  for (const task of current.tasks) {
    if (!saved.tasks.includes(task))
      return false;
  }
  return true;
}

/** Keep style and task drafts separate from the last confirmed answers. */
export class SurveyChoicesStore
{
  private readonly laterAnswersConfirmationValue = signal(false);
  private readonly toneValue = signal<StyleAnswers['tone']>(SurveyTone.Direct);
  private readonly lengthValue = signal<StyleAnswers['length']>(ReplyLength.Brief);
  private readonly citationsValue = signal(true);
  private readonly tasksValue = signal<TaskAnswers['tasks']>([]);
  private readonly ownTaskValue = signal('');
  private readonly ownTaskErrorValue = signal('');
  private readonly editingCompletedTasksValue = signal(false);

  /** Ask before changing style when doing so would remove saved task choices. */
  readonly laterAnswersConfirmation = this.laterAnswersConfirmationValue.asReadonly();
  /** Show how the member wants the assistant to address them. */
  readonly tone = this.toneValue.asReadonly();
  /** Show how much detail the member prefers. */
  readonly length = this.lengthValue.asReadonly();
  /** Show whether the member wants sources in replies. */
  readonly citations = this.citationsValue.asReadonly();
  /** List the suggested tasks selected for this assistant. */
  readonly tasks = this.tasksValue.asReadonly();
  /** Hold the optional task the member described in their own words. */
  readonly ownTask = this.ownTaskValue.asReadonly();
  /** Explain why the custom task cannot be submitted. */
  readonly ownTaskError = this.ownTaskErrorValue.asReadonly();
  /** Let a member review tasks even after finishing the survey. */
  readonly editingCompletedTasks = this.editingCompletedTasksValue.asReadonly();

  /** Reopen saved choices and use defaults for any steps without valid answers. */
  restore(steps: Pick<Progress['survey']['steps'][number], 'answers'>[]): void
  {
    const style = savedStyle.safeParse(steps[2]?.answers);
    this.toneValue.set(style.success ? style.data.tone : SurveyTone.Direct);
    this.lengthValue.set(style.success ? style.data.length : ReplyLength.Brief);
    this.citationsValue.set(style.success ? style.data.citations : true);
    const tasks = savedTasks.safeParse(steps[3]?.answers);
    this.tasksValue.set(tasks.success ? tasks.data.tasks : []);
    this.ownTaskValue.set(tasks.success ? tasks.data.ownTask ?? emptyDraft : emptyDraft);
    this.editingCompletedTasksValue.set(false);
  }

  /** Remove private choices and any pending confirmation after access changes. */
  clear(): void
  {
    this.restore([]);
    this.resetStep();
  }

  /** Discard the previous confirmation and task error when changing steps. */
  resetStep(): void
  {
    this.laterAnswersConfirmationValue.set(false);
    this.ownTaskErrorValue.set('');
  }

  /** Require fresh confirmation if a different tone would clear saved tasks. */
  chooseTone(tone: StyleAnswers['tone']): void
  {
    this.toneValue.set(tone);
    this.laterAnswersConfirmationValue.set(false);
  }

  /** Require fresh confirmation if the reply length changes again. */
  chooseLength(length: StyleAnswers['length']): void
  {
    this.lengthValue.set(length);
    this.laterAnswersConfirmationValue.set(false);
  }

  /** Wait for confirmation before changing a style that has a saved task answer. */
  askToReplaceLaterAnswers(): void
  {
    this.laterAnswersConfirmationValue.set(true);
  }

  /** Show the saved task choices so the person can revise them. */
  editTasks(): void
  {
    this.editingCompletedTasksValue.set(true);
  }

  /** Return to the completed survey when the task answer is unchanged. */
  finishEditingTasks(): void
  {
    this.editingCompletedTasksValue.set(false);
  }

  /** Change the draft citation preference without submitting the style step. */
  toggleCitations(): void
  {
    this.citationsValue.set(!this.citations());
  }

  /** Allow deselection even when all sixteen task slots are in use. */
  toggleTask(task: TaskAnswers['tasks'][number]): void
  {
    const selected = this.tasks();
    if (selected.includes(task)) {
      const remaining = new Set(selected);
      remaining.delete(task);
      this.tasksValue.set(Array.from(remaining));
      return;
    }
    if (selected.length >= taskLimit)
      return;
    this.tasksValue.set([...selected, task]);
  }

  /** Keep the edited task and retire its earlier validation message. */
  changeOwnTask(value: string): void
  {
    this.ownTaskValue.set(value);
    this.ownTaskErrorValue.set('');
  }

  /** Collect the current writing preferences for the third survey answer. */
  styleAnswers(): StyleAnswers
  {
    return { step: SurveyStep.Style, tone: this.tone(), length: this.length(), citations: this.citations() };
  }

  /** Apply the work text limits to an optional custom task before saving. */
  checkedTaskAnswers(): TaskAnswers | null
  {
    const draft = this.ownTask();
    const rawTask = draft.trim();
    const ownTask = rawTask ? checkedWorkDescription(rawTask) : null;
    if (rawTask && ownTask === null) {
      this.ownTaskErrorValue.set('Use up to 4,096 UTF-8 bytes. Tabs and new lines are allowed.');
      return null;
    }
    return { step: SurveyStep.Tasks, tasks: this.tasks(), ownTask };
  }
}
