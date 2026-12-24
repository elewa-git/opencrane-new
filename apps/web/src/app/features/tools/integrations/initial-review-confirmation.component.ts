import { Overlay } from '../../../elements/dialogs/overlay/overlay';
import { JsonPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output,
  type OnDestroy, type OnInit } from '@angular/core';
import type { ToolPolicy } from '@opencrane/protocol';
import { InitialReviewConfirmationStore }
  from '../../../../../state/tools/initial-review-confirmation.store';

@Component({
  selector: 'oc-initial-review-confirmation',
  imports: [JsonPipe, Overlay],
  templateUrl: './initial-review-confirmation.component.html',
  styleUrl: './initial-review-confirmation.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InitialReviewConfirmationComponent implements OnInit, OnDestroy {
  readonly policy = input.required<ToolPolicy>();
  readonly name = input.required<string>();
  readonly enabled = input(false);
  readonly confirmed = output();
  readonly accessEnded = output<Response>();
  protected readonly store = new InitialReviewConfirmationStore(
    this.policy, this.enabled, this.publish.bind(this), this.refuseAccess.bind(this),
  );

  /** Load the saved audience and connection facts for the current policy. */
  ngOnInit(): void {
    this.store.start();
  }

  /** Ignore pending replies once this confirmation has closed. */
  ngOnDestroy(): void {
    this.store.close();
  }

  /** Ask the containing page to publish the acknowledged review. */
  private publish(): void {
    this.confirmed.emit();
  }

  /** Pass the original refusal to the page that owns the protected details. */
  private refuseAccess(response: Response): void {
    this.accessEnded.emit(response);
  }
}
