/** @file Show the next step for a person who cannot start a personal chat. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { isOwnerOrAdmin } from '../../core/organisation-menu';
import { issues, type ChatRole, type Issue } from '../../core/chat/chat-setup.types';

/** Share the same personal chat guidance between Welcome and the workspace. */
@Component({
  selector: 'oc-chat-setup',
  templateUrl: './chat-setup.component.html',
  styleUrl: './chat-setup.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatSetupComponent
{
  protected readonly issues = issues;
  /** Show the obstacle found by the latest chat check. */
  readonly issue = input.required<Issue>();
  /** Offer organisation settings only to an owner or admin. */
  readonly role = input<ChatRole>();
  /** Prevent another check while the host is waiting for an answer. */
  readonly checking = input(false);
  /** Use the welcome heading and return route when setting up a first chat. */
  readonly onboarding = input(false);
  /** Ask the current page to check whether personal chat is now available. */
  readonly retry = output();
  protected readonly isAdmin = isOwnerOrAdmin;
  protected readonly headings: Record<Issue, string> = {
    [issues.welcome]: 'One more step before your first chat',
    [issues.provider]: 'Personal chat needs a model',
    [issues.model_access]: 'Your model access needs a check',
    [issues.spending]: 'Personal chat is waiting for a budget',
    [issues.unassigned]: 'Your workspace is set up for team conversations',
    [issues.read_only]: 'This workspace is read-only',
    [issues.unavailable]: 'We couldn’t check personal chat',
  };
}
