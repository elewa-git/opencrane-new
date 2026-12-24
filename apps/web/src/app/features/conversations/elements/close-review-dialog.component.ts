import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol';
import { ModalSheetComponent } from '../../../elements/dialogs/modal-sheet.component';
import { CloseDialog, type CloseReview } from '../../../../../state/conversations/close-review.store';

@Component({
  selector: 'oc-close-review-dialog',
  imports: [ModalSheetComponent],
  templateUrl: './close-review-dialog.component.html',
  styleUrl: './close-review-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CloseReviewDialogComponent
{
  readonly row = input<ChatConversation | undefined>();
  readonly closed = input(false);
  readonly title = input('');
  readonly review = input.required<CloseReview>();

  /** Keep each opening tied to the row and review currently on screen. */
  protected readonly dialog = new CloseDialog(this.review, this.row, this.closed);
  /** Restore keyboard focus to the button that opened the sheet. */
  protected readonly opener = viewChild<ElementRef<HTMLButtonElement>>('opener');
}
