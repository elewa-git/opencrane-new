/** @file Connect the persona editor and its confirmation dialogs to the review store. */
import { afterNextRender, ChangeDetectionStrategy, Component, type OnDestroy } from '@angular/core';
import { PersonaReviewStore } from '../../../../../../state/onboarding/persona/persona-review.store';
import { focusById, focusEdit, focusRestart, keepFocusInDialog } from './persona-review-focus';
import { ReviewState } from '../../../../../../state/onboarding/persona/persona-review.types';

const dismissKey = 'Escape';

/** Show the current revision and forward edit, approval and restart choices. */
@Component({
  selector: 'oc-persona-review',
  templateUrl: './persona-review.component.html',
  styleUrl: './persona-review.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonaReviewComponent implements OnDestroy
{
  protected readonly ReviewState = ReviewState;
  protected readonly review = new PersonaReviewStore(focusEdit, focusRestart);

  /** Wait for the review screen to appear before loading saved answers. */
  constructor()
  {
    afterNextRender(this.start.bind(this));
  }

  /** Stop outstanding reads and discard the private draft on leaving review. */
  ngOnDestroy(): void
  {
    this.review.close();
  }

  /** Begin the first review after Angular has rendered the page. */
  private start(): void
  {
    void this.review.start();
  }

  /** Show the saved approval time in UTC regardless of the browser’s time zone. */
  protected formattedApprovalTime(): string
  {
    const time = this.review.approvalTime();
    if (!time)
      return '';
    const date = new Date(time);
    const options: Intl.DateTimeFormatOptions = {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      hour12: false, timeZone: 'UTC',
    };
    const formatter = new Intl.DateTimeFormat('en-GB', options);
    return `${formatter.format(date)} UTC`;
  }

  /** Return focus to the edit button when the person closes the editor. */
  protected openEdit(): void
  {
    this.review.openEdit(focusById.bind(null, 'edit-open'));
  }

  /** Forward only the entered text so the store never needs a browser element. */
  protected updateEdit(event: Event): void
  {
    const input = event.target;
    if (input instanceof HTMLTextAreaElement)
      this.review.edit(input.value);
  }

  /** Restore focus to the restart button if the person keeps the survey. */
  protected openRestart(): void
  {
    this.review.openRestart(focusById.bind(null, 'restart-open'));
  }

  /** Keep keyboard focus inside the dialog and support cancellation with Escape. */
  protected dialogKeydown(event: KeyboardEvent): void
  {
    if (event.key === dismissKey) {
      event.preventDefault();
      this.review.cancelDialog();
    }
    keepFocusInDialog(event);
  }
}
