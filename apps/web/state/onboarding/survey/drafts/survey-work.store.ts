/** @file Keep the work draft and its membership checks together across step changes. */
import { computed, signal, type Signal } from '@angular/core';
import { savedWork } from '@opencrane/protocol-agents-survey';
import type { WorkAnswers } from '@opencrane/protocol-agents-survey/types';
import { SurveyStep } from '@opencrane/protocol-agents-survey/choices';
import type { Progress } from '@opencrane/protocol-agents-onboarding/progress';

import {
  checkedWorkDescription,
  groupIdFromRow,
  readCurrentGroups,
  sameGroupIds,
  sameWorkAnswers,
} from '../survey-work';
import { GroupStatus, WorkDecision, type GroupRow, type WorkCheck } from '../survey.types';

/** Let only the latest group list update the draft, while honouring any access refusal. */
export class SurveyWorkStore
{
  private readonly progress: Signal<Progress | null>;
  private groupRead = 0;
  private readonly descriptionValue = signal('');
  private readonly errorValue = signal('');
  private readonly confirmationValue = signal(false);
  private readonly groupsValue = signal<GroupRow[]>([]);
  private readonly groupsStateValue = signal<GroupStatus>(GroupStatus.Loading);
  private readonly hasMoreGroupsValue = signal(false);

  /** Hold the editable description of the member’s work. */
  readonly description = this.descriptionValue.asReadonly();
  /** Explain why the work answer cannot be saved. */
  readonly error = this.errorValue.asReadonly();
  /** Ask before replacing answers that depend on earlier work details. */
  readonly confirmation = this.confirmationValue.asReadonly();
  /** Show the groups returned for the current visit to the work step. */
  readonly groups = this.groupsValue.asReadonly();
  /** Tell the member when the group list can be used or retried. */
  readonly groupsState = this.groupsStateValue.asReadonly();
  /** Warn when the first page cannot show every group. */
  readonly hasMoreGroups = this.hasMoreGroupsValue.asReadonly();
  /** Warn when current membership differs from the saved work answer. */
  readonly currentGroupsChanged = computed(this.compareGroups.bind(this));

  /** Compare the draft against the same checked progress as the rest of the survey. */
  constructor(progress: Signal<Progress | null>)
  {
    this.progress = progress;
  }

  /** Forget the description and group names when the visit loses access. */
  clear(): void
  {
    this.descriptionValue.set('');
    this.groupsValue.set([]);
    this.resetStep();
  }

  /** Invalidate the old group list when moving between survey steps. */
  resetStep(): void
  {
    this.groupRead += 1;
    this.confirmationValue.set(false);
    this.errorValue.set('');
  }

  /** Leave the description blank when there is no valid second answer. */
  restore(progress: Progress): void
  {
    const secondStep = savedWork.safeParse(progress.survey.steps[1]?.answers);
    if (!secondStep.success) {
      this.descriptionValue.set('');
      return;
    }
    this.descriptionValue.set(secondStep.data.workDescription);
  }

  /** Use only the latest group list but honour access refusals on any step. */
  async loadGroups(request: AbortController, refused: (status: number) => void): Promise<void>
  {
    this.groupRead += 1;
    const read = this.groupRead;
    this.groupsStateValue.set(GroupStatus.Loading);
    this.groupsValue.set([]);
    this.hasMoreGroupsValue.set(false);
    this.confirmationValue.set(false);
    const result = await readCurrentGroups(request);
    if (request.signal.aborted)
      return;
    // A refused protected read clears answers even after the person leaves this step.
    if (result.kind === GroupStatus.Refused) {
      refused(result.status);
      return;
    }
    if (read !== this.groupRead)
      return;
    if (result.kind === GroupStatus.Failed) {
      this.groupsStateValue.set(GroupStatus.Failed);
      return;
    }
    this.groupsValue.set(result.rows);
    this.hasMoreGroupsValue.set(result.hasMore);
    this.groupsStateValue.set(GroupStatus.Ready);
  }

  /** Discard any earlier confirmation when the work description changes. */
  changeDescription(value: string): void
  {
    this.descriptionValue.set(value);
    this.errorValue.set('');
    this.confirmationValue.set(false);
  }

  /** Compare group membership once both current and saved groups are known. */
  private compareGroups(): boolean
  {
    if (this.groupsState() !== GroupStatus.Ready)
      return false;
    const saved = savedWork.safeParse(this.progress()?.survey.steps[1]?.answers);
    if (!saved.success)
      return false;
    const rows = this.groups();
    const currentIds = rows.map(groupIdFromRow);
    return !sameGroupIds(saved.data.groupIds, currentIds);
  }

  /** Confirm changes that replace saved groups or clear later answers. */
  checkedAnswers(): WorkCheck
  {
    if (this.groupsState() !== GroupStatus.Ready)
      return { state: WorkDecision.Wait };
    const description = checkedWorkDescription(this.description());
    if (description === null) {
      this.errorValue.set('Enter 1–4,096 UTF-8 bytes of text. Emoji and some letters count '
        + 'as more than one byte. Tabs and new lines are allowed; other control characters are not.');
      return { state: WorkDecision.Wait };
    }
    const rows = this.groups();
    const groupIds = rows.map(groupIdFromRow);
    const answers: WorkAnswers = { step: SurveyStep.Work, workDescription: description, groupIds };
    const saved = savedWork.safeParse(this.progress()?.survey.steps[1]?.answers);
    if (saved.success && sameWorkAnswers(saved.data, answers)) {
      return { state: WorkDecision.Unchanged };
    }
    const laterStepsSaved = (this.progress()?.survey.steps.length ?? 0) > 2;
    const groupsChanged = saved.success && !sameGroupIds(saved.data.groupIds, answers.groupIds);
    if (saved.success && (laterStepsSaved || groupsChanged) && !this.confirmation()) {
      this.confirmationValue.set(true);
      return { state: WorkDecision.Wait };
    }
    this.confirmationValue.set(false);
    return { state: WorkDecision.Save, answers };
  }
}
