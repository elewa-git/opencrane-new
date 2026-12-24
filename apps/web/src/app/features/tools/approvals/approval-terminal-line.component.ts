import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ApprovalCard } from '@opencrane/protocol';
import { ChatIconComponent } from '../../../elements/chat-icon.component';
import { terminalGlyph } from './approval-terminal-words';

@Component({
  selector: 'oc-approval-terminal-line',
  imports: [ChatIconComponent],
  templateUrl: './approval-terminal-line.component.html',
  styleUrl: './approval-terminal-line.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalTerminalLineComponent {
  readonly card = input.required<ApprovalCard>();
  readonly words = input.required<string>();
  readonly detail = input.required<string>();
  readonly opened = output<HTMLElement>();

  /** Use a separate symbol for outcomes that need attention. */
  protected glyph(): string {
    return terminalGlyph(this.card());
  }

  /** Show the action from the saved review on the compact card. */
  protected action(): string {
    return this.card().review.action;
  }

  /** Keep the opening control for focus restoration when the drawer closes. */
  protected openDetails(event: MouseEvent): void {
    if (event.currentTarget instanceof HTMLElement) {
      this.opened.emit(event.currentTarget);
    }
  }
}
