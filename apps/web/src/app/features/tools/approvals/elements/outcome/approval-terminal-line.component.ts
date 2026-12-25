/** @file Keep the final result of a tool request visible in the conversation. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { ChatIconComponent } from '../../../../../elements/chat/icons/chat-icon.component';
import { terminalGlyph } from './approval-terminal-words';

/** Open the saved details of an approval that no longer needs a decision. */
@Component({
  selector: 'oc-approval-terminal-line',
  imports: [ChatIconComponent],
  templateUrl: './approval-terminal-line.component.html',
  styleUrl: './approval-terminal-line.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalTerminalLineComponent
{
  /** Identify the original request in the list. */
  readonly card = input.required<ApprovalCard>();
  /** Give the result a short heading. */
  readonly words = input.required<string>();
  /** Explain the result or the final action taken. */
  readonly detail = input.required<string>();
  /** Return the opening control so focus can be restored later. */
  readonly opened = output<HTMLElement>();

  /** Use a separate symbol for outcomes that need attention. */
  protected glyph(): string
  {
    return terminalGlyph(this.card());
  }

  /** Show the action from the saved review on the compact card. */
  protected action(): string
  {
    return this.card().review.action;
  }

  /** Keep the opening control for focus restoration when the drawer closes. */
  protected openDetails(event: MouseEvent): void
  {
    if (event.currentTarget instanceof HTMLElement) {
      this.opened.emit(event.currentTarget);
    }
  }
}
