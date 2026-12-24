import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { BrandMarkComponent } from '../../../../elements/appearance/brand-mark.component';
import { ChatIconComponent } from '../../../../elements/chat-icon.component';

@Component({
  selector: 'oc-draft-welcome',
  imports: [BrandMarkComponent, ChatIconComponent],
  templateUrl: './draft-welcome.component.html',
  styleUrl: './draft-welcome.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DraftWelcomeComponent {
  readonly assigned = input.required<boolean>();
  readonly recipient = input.required<boolean>();
  readonly canSuggest = input.required<boolean>();
  readonly recipientChange = output<boolean>();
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
