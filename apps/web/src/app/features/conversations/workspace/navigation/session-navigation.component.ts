/** @file Present saved assistant sessions and the signed-in account in the rail and phone menu. */

import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, computed, inject, input, output,
} from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol';
import { personalSessions, teamSessions } from '../../../../../../state/conversations/list/session-search';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';
import { isAgentTurn } from '../../../../../../state/conversations/turns/chat-state';
import { knownLabel } from '../../../../../../state/presentation';
import { isOwnerOrAdmin } from '../../../../core/organisation-menu';
import { organisationName } from '../../../../core/organisation-name';
import { BrandMarkComponent } from '../../../../elements/appearance/brand-mark.component';
import { ChatIconComponent } from '../../../../elements/chat-icon.component';
import { FlutterLoaderComponent } from '../../../../elements/status/loaders/flutter-loader.component';
import { GrainLoaderComponent } from '../../../../elements/status/loaders/grain-loader.component';
import { SignOutComponent } from '../../../identity/elements/sign-out.component';
import { UsageToggleComponent } from '../usage/usage-toggle.component';

/** Show a lost turn as failed before looking up its text. */
const sessionStatusLabels = {
  working: 'Working',
  done: 'Done',
  stopped: 'Stopped',
  failed: 'Failed',
  closed: 'Closed',
  open: 'Open',
} satisfies Record<Exclude<ChatConversation['status'], 'lost' | undefined>, string>;

/** Show each saved session once in the shared or personal list. */
@Component({
  selector: 'oc-session-navigation',
  imports: [
    BrandMarkComponent, ChatIconComponent, FlutterLoaderComponent, GrainLoaderComponent,
    NgTemplateOutlet, SignOutComponent, UsageToggleComponent,
  ],
  templateUrl: './session-navigation.component.html',
  styleUrl: './session-navigation.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.desktop]': 'desktop()' },
})
export class SessionNavigationComponent
{
  /** Include the desktop search button and organisation mark above the session list. */
  readonly desktop = input(false);
  /** Leave only one copy of the account controls active when the phone menu opens. */
  readonly showAccount = input(true);
  /** Enable a new draft once the workspace has loaded the member and their sessions. */
  readonly canOpenDraft = input.required<boolean>();
  /** Let the usage control honour a session closure that has just arrived. */
  readonly isClosedConversation = input.required<boolean>();
  /** Keep the active row in sync with the latest title in the transcript. */
  readonly title = input.required<string>();
  /** Ask the workspace to focus its session search dialog. */
  readonly findRequested = output<void>();
  /** Ask the workspace to start a draft and move focus to the composer. */
  readonly draftRequested = output<void>();
  /** Pass the chosen session to the workspace so it can close the menu and restore focus. */
  readonly sessionSelected = output<string>();

  protected readonly chat = inject(ChatSessionStore);
  protected readonly isOwnerOrAdmin = isOwnerOrAdmin;
  protected readonly teamSession = this.chat.teamSession;
  protected readonly organisation = organisationName() || 'Your organisation';
  protected readonly initials = computed(() => this.chat.displayName().split(/\s+/).map(word => word[0]).slice(0, 2).join('').toUpperCase());
  protected readonly teamConversations = computed(teamSessions.bind(null, this.chat.conversations));
  protected readonly personalConversations = computed(personalSessions.bind(null, this.chat.conversations));

  /** Follow the active session and leave other sessions on their saved list status. */
  protected rowStatus(id: string, status = 'open'): string
  {
    if (id !== this.chat.selected())
      return this.displayStatus(status);
    if (this.isClosedConversation())
      return 'closed';
    if (this.chat.active())
      return 'working';
    const replies = this.chat.turns().filter(isAgentTurn);
    const current = replies.at(-1)?.state ?? status;
    return this.displayStatus(current);
  }
  /** Show a lost turn as a failure in the conversation list. */
  private displayStatus(status: string): string { return status === 'lost' ? 'failed' : status; }
  /** Use the open label when a saved status has no display text. */
  protected words(status: string): string
  {
    return knownLabel(sessionStatusLabels, status, sessionStatusLabels.open);
  }
}
