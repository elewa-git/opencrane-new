/** @file Offer draft suggestions and recipient choices in a new assistant chat. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { BrandMarkComponent } from '../../../../elements/appearance/brand-mark.component';
import { ChatIconComponent } from '../../../../elements/chat/icons/chat-icon.component';

/** Let a member choose a suggestion without sending it. */
@Component({
  selector: 'oc-draft-welcome',
  imports: [BrandMarkComponent, ChatIconComponent],
  templateUrl: './draft-welcome.component.html',
  styleUrl: './draft-welcome.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DraftWelcomeComponent
{
  /** Show whether the member has an assigned personal assistant. */
  readonly assigned = input.required<boolean>();
  /** Show whether the recipient list is open. */
  readonly recipient = input.required<boolean>();
  /** Offer starter messages only when the draft is ready. */
  readonly canSuggest = input.required<boolean>();
  /** Ask the workspace to show or hide the recipient list. */
  readonly recipientChange = output<boolean>();
  /** Place the selected suggestion in the draft. */
  readonly starter = output<string>();

  protected readonly starters = [
    {
      title: 'Prepare for a meeting',
      icon: 'clock',
      prompt: 'Help me prepare for a meeting. Ask me about the people, the goal and what I need to decide.',
    },
    {
      title: 'Draft a reply',
      icon: 'reply',
      prompt: 'Help me write a warm, concise reply to this message: ',
    },
    {
      title: 'Summarise my notes',
      icon: 'notes',
      prompt: 'Pull out the decisions, open questions and next steps from these notes: ',
    },
  ];
}
