import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';

@Component({
  selector: 'oc-memory-free-notice',
  imports: [SharedStateComponent],
  templateUrl: './memory-free-notice.component.html',
  styleUrl: './memory-free-notice.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemoryFreeNoticeComponent {
  readonly detail = input.required<string>();
  readonly memoryFreeSelected = output<void>();
}
