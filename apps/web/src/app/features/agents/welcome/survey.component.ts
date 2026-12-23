import {
  afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, ViewChild,
  type OnDestroy,
} from '@angular/core';
import { NAVIGATE } from '../../../core/navigate';
import { SharedState } from '../../../shared-state/shared-state';
import { SurveyStore } from '../../../../../state/onboarding/survey.store';

@Component({
  selector: 'oc-survey-screen',
  imports: [SharedState],
  templateUrl: './survey.component.html',
  styleUrl: './survey.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyScreen implements OnDestroy {
  @ViewChild('stepHeading') private stepHeading?: ElementRef<HTMLHeadingElement>;
  protected readonly survey = new SurveyStore(inject(NAVIGATE), this.focusHeading.bind(this));

  /** Wait for the first render before reading private progress. */
  constructor() {
    afterNextRender(this.survey.startLoad.bind(this.survey));
  }

  /** Close only this screen’s requests when the person leaves the survey. */
  ngOnDestroy(): void {
    this.survey.close();
  }

  /** Move keyboard focus to the new step once its heading is available. */
  private focusHeading(): void {
    this.stepHeading?.nativeElement.focus();
  }
}
