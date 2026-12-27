/** @file Present saved assistant sessions and the signed-in account in the rail and phone menu. */

import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, computed, inject, input, output,
} from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { ConversationStatus } from '../../../../../../state/conversations/list/conversation-list.types';
import {
  personalSessions, teamSessions,
} from '../../../../../../state/conversations/list/session-search';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';
import { isAgentTurn } from '../../../../../../state/conversations/turns/chat-state';
import { TurnState } from '../../../../../../state/conversations/turns/chat-state.types';
import { knownLabel } from '../../../../../../state/presentation';
import { isOwnerOrAdmin } from '../../../../core/organisation-menu';
import { organisationName } from '../../../../core/organisation-name';
import { BrandMarkComponent } from '../../../../elements/appearance/brand-mark.component';
import { ChatIcon } from '../../../../elements/chat/icons/chat-icon.types';
import { ChatIconComponent } from '../../../../elements/chat/icons/chat-icon.component';
import { FlutterLoaderComponent } from '../../../../elements/status/loaders/flutter-loader.component';
import { GrainLoaderComponent } from '../../../../elements/status/loaders/grain-loader.component';
import { SignOutComponent } from '../../../identity/elements/sign-out.component';
import { UsageToggleComponent } from '../usage/usage-toggle.component';

/** Use a neutral account label if the server supplied no organisation name. */
const defaultOrganisation = 'Your organisation';

/** Limit the account badge to the first two initials. */
const initialsLimit = 2;

/** Stagger the first rows without delaying the rest of a long list. */
const lastAnimatedRow = 40;

/** Use the first part of the session identifier when a saved row has no title yet. */
const titleIdLength = 8;

/** Show a lost turn as failed before looking up its text. */
const sessionStatusLabels = {
  [TurnState.Working]: 'Working',
  [TurnState.Done]: 'Done',
  [TurnState.Stopped]: 'Stopped',
  [TurnState.Failed]: 'Failed',
  [ConversationStatus.Closed]: 'Closed',
  [ConversationStatus.Open]: 'Open',
} satisfies Record<Exclude<ChatConversation['status'], typeof TurnState.Lost | undefined>, string>;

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
  protected readonly icons = ChatIcon;
  protected readonly isOwnerOrAdmin = isOwnerOrAdmin;
  protected readonly teamSession = this.chat.teamSession;
  protected readonly organisation = organisationName() || defaultOrganisation;
  /** Name an untitled shared session without displaying its internal identifier. */
  protected readonly sharedFallback = 'Shared session';
  protected readonly lastAnimatedRow = lastAnimatedRow;
  protected readonly titleIdLength = titleIdLength;
  protected readonly turnState = TurnState;
  protected readonly initials = computed(this.accountInitials.bind(this));
  protected readonly teamConversations = computed(teamSessions.bind(null, this.chat.conversations));
  protected readonly personalConversations = computed(
    personalSessions.bind(null, this.chat.conversations),
  );

  /** Use the first letters of the displayed name in the account link. */
  private accountInitials(): string
  {
    const name = this.chat.displayName();
    const words = name.split(/\s+/u);
    const firstWords = words.slice(0, initialsLimit);
    let initials = '';
    for (const word of firstWords)
      initials += word.charAt(0);
    return initials.toUpperCase();
  }

  /** Announce the result of loading sessions without making the whole list a live region. */
  protected railAnnouncement(): string
  {
    if (this.chat.railLoading())
      return 'Loading sessions';
    if (this.chat.railUnavailable())
      return 'Sessions unavailable';
    return 'Sessions loaded';
  }

  /** Follow the active session and leave other sessions on their saved list status. */
  protected rowStatus(id: string, status: ChatConversation['status'] = ConversationStatus.Open): string
  {
    if (id !== this.chat.selected())
      return this.displayStatus(status);
    if (this.isClosedConversation())
      return ConversationStatus.Closed;
    if (this.chat.active())
      return TurnState.Working;
    const turns = this.chat.turns();
    const replies = turns.filter(isAgentTurn);
    const current = replies.at(-1)?.state ?? status;
    return this.displayStatus(current);
  }
  /** Show a lost turn as a failure in the conversation list. */
  private displayStatus(status: string): string
  {
    return status === TurnState.Lost ? TurnState.Failed : status;
  }

  /** Use the open label when a saved status has no display text. */
  protected words(status: string): string
  {
    return knownLabel(sessionStatusLabels, status, sessionStatusLabels[ConversationStatus.Open]);
  }
}
