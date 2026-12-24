import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { SharedStateComponent } from '../elements/status/shared-state.component';

@Component({
  selector: 'oc-memory-free-notice',
  imports: [SharedStateComponent],
  templateUrl: './memory-free-notice.html',
  styleUrl: './memory-free-notice.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemoryFreeNotice {
  readonly detail = input.required<string>();
  readonly memoryFreeSelected = output<void>();
}
