/** @file Show the next step for a person who cannot start a personal chat. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ChatContext } from '@opencrane/protocol';
import { isOwnerOrAdmin } from '../../core/organisation-menu';

type Issue = NonNullable<ChatContext['personalChatIssue']>;

/** Share the same personal chat guidance between Welcome and the workspace. */
@Component({
  selector: 'oc-chat-setup',
  templateUrl: './chat-setup.component.html',
  styleUrl: './chat-setup.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatSetupComponent {
  /** Show the obstacle found by the latest chat check. */
  readonly issue = input.required<Issue>();
  /** Offer organisation settings only to an owner or admin. */
  readonly role = input<ChatContext['role']>();
  /** Prevent another check while the host is waiting for an answer. */
  readonly checking = input(false);
  /** Use the welcome heading and return route when setting up a first chat. */
  readonly onboarding = input(false);
  /** Ask the current page to check whether personal chat is now available. */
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
