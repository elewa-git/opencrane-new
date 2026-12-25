/** @file Coordinate assistant session search, previews and side panels for this visit. */

import { computed, signal } from '@angular/core';
import { PhoneMenuStore } from '../../navigation/phone-menu.store';
import { findSessions } from '../list/session-search';
import { WorkspaceTab, type PanelSession } from './workspace.types';

/** Keep the session beside the transcript only when both fit on screen. */
const desktopWidth = 1100;

/** Remember panel choices and searches for a single visit to the assistant workspace. */
export class WorkspacePanelStore
{
  private readonly chat: PanelSession;
  private previousConversation: string;
  private previouslyDenied: boolean;
  private readonly recipientValue = signal(true);
  private readonly tabValue = signal<WorkspaceTab>(WorkspaceTab.Files);
  private readonly approvalValue = signal(false);
  private readonly desktopValue = signal(false);
  private readonly preference = signal<boolean | undefined>(undefined);
  private readonly overlayValue = signal(false);
  private readonly previewValue = signal('');
  private readonly queryValue = signal('');

  /** Keep the phone menu separate from the selected panel tab. */
  readonly navigation = new PhoneMenuStore();
  /** Show whether the member has selected an assistant for the draft. */
  readonly recipient = this.recipientValue.asReadonly();
  /** Retain the selected tab across desktop and phone layouts. */
  readonly tab = this.tabValue.asReadonly();
  /** Draw attention to an approval that still needs a decision. */
  readonly approvalWaiting = this.approvalValue.asReadonly();
  /** Show a side panel only when there is enough room for the transcript too. */
  readonly desktop = this.desktopValue.asReadonly();
  /** Remember if this member has explicitly opened or closed the side panel. */
  readonly panel = this.preference.asReadonly();
  /** Show the session details over the transcript on a narrow display. */
  readonly overlay = this.overlayValue.asReadonly();
  /** Identify the file selected for preview. */
  readonly preview = this.previewValue.asReadonly();
  /** Keep the current filter while the conversation list changes. */
  readonly search = this.queryValue.asReadonly();
  /** Use the saved choice or the available room to place the panel. */
  readonly expanded = computed(this.isExpanded.bind(this));
  /** Return visible conversations that match the current search. */
  readonly matches = computed(this.matchingSessions.bind(this));

  /** Use the opening width until the host reports a resize. */
  constructor(chat: PanelSession, width: number)
  {
    this.chat = chat;
    this.previousConversation = chat.selected();
    this.previouslyDenied = chat.denied();
    this.desktopValue.set(width >= desktopWidth);
  }

  /** Discard a previous chat's capture on navigation and clear protected panels on refusal. */
  sessionChange()
  {
    const conversation = this.chat.selected();
    const denied = this.chat.denied();
    const accessRevoked = !this.previouslyDenied && denied;
    const resetCapture = conversation !== this.previousConversation || accessRevoked;
    this.previousConversation = conversation;
    this.previouslyDenied = denied;
    return { resetCapture, accessRevoked };
  }

  /** A new draft starts with the personal assistant selected and navigation closed. */
  newDraft(): void
  {
    this.recipientValue.set(true);
    this.navigation.close();
  }

  /** Let the composer know when the member has chosen a recipient. */
  chooseRecipient(selected: boolean): void
  {
    this.recipientValue.set(selected);
  }

  /** Indicate whether the current member needs to review a tool request. */
  showApproval(waiting: boolean): void
  {
    this.approvalValue.set(waiting);
  }

  /** Close phone controls as their desktop counterparts become available. */
  resized(width: number): void
  {
    this.desktopValue.set(width >= desktopWidth);
    if (this.desktop())
      this.closeDrawer();
    this.navigation.resized(width);
  }

  /** Leave the desktop preference alone when opening a phone drawer. */
  toggle(): void
  {
    if (this.chat.requestedUnavailable() || this.chat.requestedLookupFailed())
      return;
    if (!this.desktop())
    {
      this.overlayValue.set(true);
    }
    else
    {
      this.preference.set(!this.expanded());
    }
  }

  /** Let the host return focus after the drawer animation finishes. */
  closeDrawer(): void
  {
    this.overlayValue.set(false);
  }

  /** Retain a tab choice independently of the panel's visibility. */
  select(tab: WorkspaceTab): void
  {
    this.tabValue.set(tab);
  }

  /** Reveal a saved file or screenshot in the current layout. */
  showFiles(): void
  {
    this.select(WorkspaceTab.Files);
    if (!this.desktop())
    {
      this.overlayValue.set(true);
    }
    else
    {
      this.preference.set(true);
    }
  }

  /** Let the preview check this file against the current conversation. */
  previewFile(path: string): void
  {
    this.previewValue.set(path);
  }

  /** Discard the previous path on dismissal or a change of session. */
  closePreview(): void
  {
    this.previewValue.set('');
  }

  /** Search only the sessions the workspace has already loaded. */
  searchFor(query: string): void
  {
    this.queryValue.set(query);
  }

  /** Hide private controls as soon as the member loses access. */
  closeAfterAccessLoss(): void
  {
    this.approvalValue.set(false);
    this.closeDrawer();
    this.navigation.close();
  }

  /** Hide the panel while the requested link cannot be opened. */
  private isExpanded(): boolean
  {
    if (this.chat.requestedUnavailable() || this.chat.requestedLookupFailed())
      return false;
    if (this.desktop())
      return this.panel() ?? (Boolean(this.chat.selected()) || this.chat.denied());
    return this.overlay();
  }

  /** Follow changes in both the visible list and the search field. */
  private matchingSessions()
  {
    return findSessions(this.chat.conversations, this.search);
  }
}
