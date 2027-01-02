/** @file Ask for confirmation before permanently closing the selected conversation. */

import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { OverlayPanelComponent } from '../../../../elements/dialogs/overlay-panel.component';
import { CloseDialogStore, type CloseReviewStore } from '../../../../../../state/conversations/controls/close-review.store';

/** Keep the confirmation tied to the conversation that opened the dialog. */
@Component({
  selector: 'oc-close-review-dialog',
  imports: [OverlayPanelComponent],
  templateUrl: './close-review-dialog.component.html',
  styleUrl: './close-review-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CloseReviewDialogComponent
{
  /** Identify the conversation currently under review. */
  readonly row = input<ChatConversation | undefined>();
  /** Disable another close after the conversation has ended. */
  readonly closed = input(false);
  /** Display the name the member used to recognise the conversation. */
  readonly title = input('');
  /** Delegate confirmation and lost reply checks to the conversation store. */
  readonly review = input.required<CloseReviewStore>();

  /** Keep each opening tied to the row and review currently on screen. */
  protected readonly dialog = new CloseDialogStore(this.review, this.row, this.closed);
  /** Restore keyboard focus to the button that opened the sheet. */
  protected readonly opener = viewChild<ElementRef<HTMLButtonElement>>('opener');
}
