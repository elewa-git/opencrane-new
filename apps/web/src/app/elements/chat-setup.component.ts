import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ChatContext } from '@opencrane/protocol';
import { isOwnerOrAdmin } from '../../../state/navigation/organisation/organisation-pages';

type Issue = NonNullable<ChatContext['personalChatIssue']>;

@Component({
  selector: 'oc-chat-setup',
  templateUrl: './chat-setup.component.html',
  styleUrl: './chat-setup.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatSetupComponent {
  readonly issue = input.required<Issue>();
  readonly role = input<ChatContext['role']>();
  readonly checking = input(false);
  readonly onboarding = input(false);
  readonly retry = output();
  protected readonly isAdmin = isOwnerOrAdmin;
  protected readonly headings: Record<Issue, string> = {
    welcome: 'One more step before your first chat',
    provider: 'Personal chat needs a model',
    model_access: 'Your model access needs a check',
    spending: 'Personal chat is waiting for a budget',
    unassigned: 'Your workspace is set up for team conversations',
    read_only: 'This workspace is read-only',
    unavailable: 'We couldn’t check personal chat',
  };
}
