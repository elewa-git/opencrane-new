/** @file Present saved conversations and their search controls to the signed-in member. */

import { ChangeDetectionStrategy, Component, ElementRef, viewChild,
  type OnDestroy, type OnInit } from '@angular/core';
import { NavigationMenuComponent } from '../../elements/dialogs/menu/navigation-menu.component';
import { ChatIconComponent } from '../../elements/chat/icons/chat-icon.component';
import { WorkspaceAddress } from '../../../../state/navigation/workspace/workspace-addresses';
import { entryPaths } from '../../../../state/onboarding/entry';
import { PhoneMenuStore } from '../../../../state/navigation/phone-menu.store';
import { ConversationListStore } from '../../../../state/conversations/list/conversation-list.store';
import { ConversationSection } from '../../../../state/conversations/list/conversation-section.types';
import {
  AssistantKind, ConversationMode, welcomeRowKind, type ConversationListRow,
} from '../../../../state/conversations/list/conversation-list.types';

const archivedWelcome = entryPaths.welcome + '?section=' + ConversationSection.Archived;
const emptySearch = '';
const assistantIcon = 'agent';
const colleagueIcon = 'hash';

/** Keep navigation and keyboard focus with the visible conversation list. */
@Component({
  selector: 'oc-conversations',
  imports: [NavigationMenuComponent, ChatIconComponent],
  templateUrl: './conversations.component.html',
  styleUrl: './conversations.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConversationsComponent implements OnInit, OnDestroy
{
  /** Use the same destinations in the desktop and phone menus. */
  protected readonly address = WorkspaceAddress;
  /** Keep the active tab and its list query in sync. */
  protected readonly sections = ConversationSection;
  protected readonly list = new ConversationListStore();
  protected readonly navigation = new PhoneMenuStore();
  protected readonly menuOpener = viewChild<ElementRef<HTMLButtonElement>>('navigationOpener');

  /** Open the section requested in the address or start with recent conversations. */
  ngOnInit(): void
  {
    const address = new URL(location.href);
    const section = address.searchParams.get('section');
    const initial = section === ConversationSection.Archived
      ? ConversationSection.Archived : ConversationSection.Recent;
    void this.list.change(initial, emptySearch);
  }

  /** Stop pending list requests when the page closes. */
  ngOnDestroy(): void
  {
    this.list.destroy();
  }

  /** Keep the current search when switching between recent and archived chats. */
  protected choose(section: ConversationSection): void
  {
    if (section === this.list.section())
      return;
    const path = section === ConversationSection.Archived
      ? WorkspaceAddress.Archived : WorkspaceAddress.Conversations;
    history.replaceState({}, '', path);
    void this.list.change(section, this.list.query());
    this.navigation.close();
  }

  /** Search the current section as the member edits the text. */
  protected searchChanged(event: Event): void
  {
    const field = event.target;
    if (!(field instanceof HTMLInputElement))
      return;
    void this.list.change(this.list.section(), field.value);
  }

  /** Show the full section again and return focus to the search field. */
  protected clearSearch(): void
  {
    const field = document.querySelector<HTMLInputElement>('#conversation-search');
    if (field)
      field.value = emptySearch;
    void this.list.change(this.list.section(), emptySearch);
    field?.focus();
  }

  /** Link each saved row to its welcome, assistant or colleague conversation. */
  protected href(row: ConversationListRow): string
  {
    if (row.kind === welcomeRowKind) {
      return row.archived ? archivedWelcome : row.route;
    }
    const base = row.mode === ConversationMode.Assistant
      ? WorkspaceAddress.Assistant : WorkspaceAddress.Direct;
    return `${base}?conversation=${encodeURIComponent(row.conversationId)}`;
  }

  /** Distinguish the conversation types in the list. */
  protected mode(row: ConversationListRow): string
  {
    if (row.kind === welcomeRowKind)
      return 'Completed welcome · Read-only';
    if (row.mode === ConversationMode.Group)
      return 'Group chat';
    if (row.mode === ConversationMode.Colleague)
      return 'Direct chat';
    if (row.assistantKind === AssistantKind.Team)
      return 'Shared assistant';
    return 'Personal assistant';
  }

  /** Choose the icon for the current kind of conversation. */
  protected glyph(row: ConversationListRow): string
  {
    if (row.kind === welcomeRowKind)
      return assistantIcon;
    return row.mode === ConversationMode.Assistant ? assistantIcon : colleagueIcon;
  }

  /** Keep each saved row identifiable when the results change. */
  protected rowId(row: ConversationListRow): string
  {
    if (row.kind === welcomeRowKind)
      return `welcome:${row.welcomeId}`;
    return `conversation:${row.conversationId}`;
  }
}
