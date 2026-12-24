import { ChangeDetectionStrategy, Component, ElementRef, signal, viewChild,
  type OnDestroy, type OnInit } from '@angular/core';
import { NavigationMenuComponent } from '../elements/dialogs/navigation-menu.component';
import { ChatIcon } from './icon';
import { ConversationList } from '../../../state/conversations/conversation-list.store';
import type {
  ConversationListRow, ConversationSection,
} from '../../../state/conversations/conversation-list.types';

@Component({
  selector: 'oc-conversations',
  imports: [NavigationMenuComponent, ChatIcon],
  templateUrl: './conversations.html',
  styleUrl: './conversations.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Conversations implements OnInit, OnDestroy {
  protected readonly list = new ConversationList();
  protected readonly navigationOpen = signal(false);
  protected readonly menuOpener = viewChild<ElementRef<HTMLButtonElement>>('navigationOpener');

  ngOnInit(): void {
    const section = new URL(location.href).searchParams.get('section');
    void this.list.change(section === 'archived' ? 'archived' : 'recent', '');
  }

  ngOnDestroy(): void {
    this.list.destroy();
  }

  protected choose(section: ConversationSection): void {
    if (section === this.list.section()) return;
    const path = section === 'archived' ? '/workspace/conversations?section=archived'
      : '/workspace/conversations';
    history.replaceState({}, '', path);
    void this.list.change(section, this.list.query());
    this.navigationOpen.set(false);
  }

  protected searchChanged(event: Event): void {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) return;
    void this.list.change(this.list.section(), field.value);
  }

  protected clearSearch(): void {
    const field = document.querySelector<HTMLInputElement>('#conversation-search');
    if (field) field.value = '';
    void this.list.change(this.list.section(), '');
    field?.focus();
  }

  protected href(row: ConversationListRow): string {
    if (row.kind === 'welcome') {
      return row.archived ? '/welcome?section=archived' : row.route;
    }
    const base = row.mode === 'agent_session' ? '/workspace' : '/workspace/direct';
    return `${base}?conversation=${encodeURIComponent(row.conversationId)}`;
  }

  protected mode(row: ConversationListRow): string {
    if (row.kind === 'welcome') return 'Completed welcome · Read-only';
    if (row.mode === 'group') return 'Group chat';
    if (row.mode === 'direct') return 'Direct chat';
    if (row.assistantKind === 'team') return 'Shared assistant';
    return 'Personal assistant';
  }

  protected glyph(row: ConversationListRow): string {
    if (row.kind === 'welcome') return 'agent';
    return row.mode === 'agent_session' ? 'agent' : 'hash';
  }

  protected rowId(row: ConversationListRow): string {
    if (row.kind === 'welcome') return `welcome:${row.welcomeId}`;
    return `conversation:${row.conversationId}`;
  }
}
