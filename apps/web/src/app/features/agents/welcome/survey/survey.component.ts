/** @file Render the welcome survey and pass answers to the current visit’s store. */
import {
  afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, viewChild,
  type OnDestroy,
} from '@angular/core';
import {
  ReplyLength, SuggestedTask, SurveyStep, SurveyTone,
} from '@opencrane/protocol-agents-survey/choices';
import { NAVIGATE } from '../../../../core/navigate';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { SurveyStore } from '../../../../../../state/onboarding/survey/survey.store';
import {
  GroupStatus, SurveyNotice, SurveyState,
} from '../../../../../../state/onboarding/survey/survey.types';

const ChoiceKey = {
  Select: ' ',
  LegacySelect: 'Spacebar',
  Next: 'ArrowRight',
  Down: 'ArrowDown',
  Previous: 'ArrowLeft',
  Up: 'ArrowUp',
} as const;

/** Give each survey visit a fresh draft and move focus as the member changes steps. */
@Component({
  selector: 'oc-survey-screen',
  imports: [SharedStateComponent],
  templateUrl: './survey.component.html',
  styleUrl: './survey.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyComponent implements OnDestroy
{
  protected readonly GroupStatus = GroupStatus;
  protected readonly ReplyLength = ReplyLength;
  protected readonly SuggestedTask = SuggestedTask;
  protected readonly SurveyNotice = SurveyNotice;
  protected readonly SurveyState = SurveyState;
  protected readonly SurveyStep = SurveyStep;
  protected readonly SurveyTone = SurveyTone;
  private readonly stepHeading = viewChild<ElementRef<HTMLHeadingElement>>('stepHeading');
  protected readonly survey = new SurveyStore(inject(NAVIGATE), this.focusHeading.bind(this));

  /** Wait for the first render before reading private progress. */
  constructor()
  {
    afterNextRender(this.survey.startLoad.bind(this.survey));
  }

  /** Close only this screen’s requests when the person leaves the survey. */
  ngOnDestroy(): void
  {
    this.survey.close();
  }

  /** Forward a typed name so a late suggestion cannot overwrite it. */
  protected changeName(event: Event): void
  {
    const field = event.target;
    if (!(field instanceof HTMLInputElement))
      return;
    this.survey.nameDraft.changeName(field.value);
  }

  /** Pass the optional pronouns to the draft for validation. */
  protected changePronouns(event: Event): void
  {
    const field = event.target;
    if (!(field instanceof HTMLInputElement))
      return;
    this.survey.nameDraft.changePronouns(field.value);
  }

  /** Pass the work description to the store before checking its length. */
  protected changeWork(event: Event): void
  {
    const field = event.target;
    if (!(field instanceof HTMLTextAreaElement))
      return;
    this.survey.work.changeDescription(field.value);
  }

  /** Forward the custom task without submitting the form. */
  protected changeOwnTask(event: Event): void
  {
    const field = event.target;
    if (!(field instanceof HTMLTextAreaElement))
      return;
    this.survey.choices.changeOwnTask(field.value);
  }

  /** Keep the browser on the form until the store confirms the next step. */
  protected continue(event: Event): Promise<void>
  {
    event.preventDefault();
    return this.survey.continue();
  }

  /** Use Space to choose and wrap arrow-key focus within the radio group. */
  protected moveChoice(event: KeyboardEvent): void
  {
    const current = event.currentTarget;
    if (!(current instanceof HTMLElement))
      return;
    if (event.key === ChoiceKey.Select || event.key === ChoiceKey.LegacySelect) {
      event.preventDefault();
      current.click();
      return;
    }
    let movement = 0;
    if (event.key === ChoiceKey.Next || event.key === ChoiceKey.Down)
      movement = 1;
    if (event.key === ChoiceKey.Previous || event.key === ChoiceKey.Up)
      movement = -1;
    if (movement === 0)
      return;
    event.preventDefault();
    const choices = Array.from(current.parentElement?.querySelectorAll<HTMLElement>('[role=radio]') ?? []);
    const currentIndex = choices.indexOf(current);
    const nextIndex = (currentIndex + movement + choices.length) % choices.length;
    choices[nextIndex]?.focus();
  }

  /** Move keyboard focus to the new step once its heading is available. */
  private focusHeading(): void
  {
    const heading = this.stepHeading();
    heading?.nativeElement.focus();
  }
}
