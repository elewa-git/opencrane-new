/** @file Show the workspace notice for a fresh turn without Memory. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { PresentationState } from '../../../../core/presentation.types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';

/** Let a member ask for a turn without the current Memory context. */
@Component({
  selector: 'oc-memory-free-notice',
  imports: [SharedStateComponent],
  templateUrl: './memory-free-notice.component.html',
  styleUrl: './memory-free-notice.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemoryFreeNoticeComponent
{
  protected readonly state = PresentationState;
  /** Explain which action needs a fresh turn. */
  readonly detail = input.required<string>();
  /** Request a memory-free draft without sending the text. */
  readonly memoryFreeSelected = output<void>();
}
