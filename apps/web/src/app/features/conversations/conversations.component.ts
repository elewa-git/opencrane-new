/** @file Present saved conversations and their search controls to the signed-in member. */

import { ChangeDetectionStrategy, Component, ElementRef, viewChild,
  type OnDestroy, type OnInit } from '@angular/core';
import { NavigationMenuComponent } from '../../elements/dialogs/menu/navigation-menu.component';
import { ChatIconComponent } from '../../elements/chat-icon.component';
import { PhoneMenuStore } from '../../../../state/navigation/phone-menu.store';
import { ConversationListStore } from '../../../../state/conversations/list/conversation-list.store';
import type {
  ConversationListRow, ConversationSection,
} from '../../../../state/conversations/list/conversation-list.types';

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
  protected readonly list = new ConversationListStore();
  protected readonly navigation = new PhoneMenuStore();
  protected readonly menuOpener = viewChild<ElementRef<HTMLButtonElement>>('navigationOpener');

  /** Open the section requested in the address or start with recent conversations. */
  ngOnInit(): void {
    const section = new URL(location.href).searchParams.get('section');
    void this.list.change(section === 'archived' ? 'archived' : 'recent', '');
  }

  /** Stop pending list requests when the page closes. */
  ngOnDestroy(): void {
    this.list.destroy();
  }

  /** Keep the current search when switching between recent and archived chats. */
  protected choose(section: ConversationSection): void {
    if (section === this.list.section()) return;
    const path = section === 'archived' ? '/workspace/conversations?section=archived'
      : '/workspace/conversations';
    history.replaceState({}, '', path);
    void this.list.change(section, this.list.query());
    this.navigation.close();
  }

  /** Search the current section as the member edits the text. */
  protected searchChanged(event: Event): void {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) return;
    void this.list.change(this.list.section(), field.value);
  }

  /** Show the full section again and return focus to the search field. */
  protected clearSearch(): void {
    const field = document.querySelector<HTMLInputElement>('#conversation-search');
    if (field) field.value = '';
    void this.list.change(this.list.section(), '');
    field?.focus();
  }

  /** Link each saved row to its welcome, assistant or colleague conversation. */
  protected href(row: ConversationListRow): string {
    if (row.kind === 'welcome') {
      return row.archived ? '/welcome?section=archived' : row.route;
    }
    const base = row.mode === 'agent_session' ? '/workspace' : '/workspace/direct';
    return `${base}?conversation=${encodeURIComponent(row.conversationId)}`;
  }

  /** Distinguish the conversation types in the list. */
  protected mode(row: ConversationListRow): string {
    if (row.kind === 'welcome') return 'Completed welcome · Read-only';
    if (row.mode === 'group') return 'Group chat';
    if (row.mode === 'direct') return 'Direct chat';
    if (row.assistantKind === 'team') return 'Shared assistant';
    return 'Personal assistant';
  }

  /** Choose the icon for the current kind of conversation. */
  protected glyph(row: ConversationListRow): string {
    if (row.kind === 'welcome') return 'agent';
    return row.mode === 'agent_session' ? 'agent' : 'hash';
  }

  /** Keep each saved row identifiable when the results change. */
  protected rowId(row: ConversationListRow): string {
    if (row.kind === 'welcome') return `welcome:${row.welcomeId}`;
    return `conversation:${row.conversationId}`;
  }
}
