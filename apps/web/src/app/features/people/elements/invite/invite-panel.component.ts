/** @file Guide an administrator through requesting and copying an invitation link. */

import {
  ChangeDetectionStrategy, Component, input, output, type OnDestroy,
} from '@angular/core';
import { writeClipboardText } from '../../../../core/clipboard';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { OverlayPanelComponent } from '../../../../elements/dialogs/overlay-panel.component';
import { DialogFocusStore } from '../../../../../../state/people/dialogs/dialog-focus.store';
import { InviteStage } from '../../../../../../state/people/invitations/invite.types';
import { InviteStore } from '../../../../../../state/people/invitations/invite.store';
import { PeopleNotice, Tab } from '../../../../../../state/people/people.types';

/** Handle the invitation drawer and pass edits to its store. */
@Component({
  selector: 'oc-invite-panel',
  imports: [OverlayPanelComponent, SharedStateComponent],
  templateUrl: './invite-panel.component.html',
  styleUrl: './invite-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvitePanelComponent implements OnDestroy
{
  protected readonly notices = PeopleNotice;
  protected readonly directoryTabs = Tab;
  protected readonly drawerFocus = new DialogFocusStore();
  protected readonly stages = InviteStage;
  /** Show invitation actions when the directory grants permission. */
  readonly allowed = input(false);
  /** Keep the pending invitation available across tab changes. */
  readonly selectedTab = input<Tab>(Tab.Members);
  /** Tell the directory when the caller can no longer see protected rows. */
  readonly accessLost = output<number>();
  /** Ask the directory to display the Invitations tab. */
  readonly showInvitations = output<void>();
  protected readonly invitation = new InviteStore(
    this.allowed, this.accessLost.emit.bind(this.accessLost),
    this.showInvitations.emit.bind(this.showInvitations),
  );
  /** Tell the opener when the invitation action cannot be used. */
  readonly unavailable = this.invitation.unavailable;

  /** Select the whole invitation link for copying by hand. */
  protected selectLink(): void
  {
    const field = document.getElementById('invitation-link');
    if (field instanceof HTMLInputElement)
      field.select();
  }

  /** Discard replies belonging to the drawer when its parent leaves the page. */
  ngOnDestroy(): void
  {
    this.drawerFocus.clear();
    this.invitation.destroy();
  }

  /** Hide the drawer immediately when another directory read reports lost access. */
  clearAccess(): void
  {
    this.invitation.clearAccess();
  }

  /** Focus the form after it opens and remember where to return on close. */
  open(button: HTMLButtonElement): void
  {
    const opened = this.invitation.open();
    this.drawerFocus.rememberIfOpened(button, opened);
    if (opened)
      requestAnimationFrame(this.focusForm.bind(this));
  }

  /** Focus the email field if the drawer is still showing the form. */
  private focusForm(): void
  {
    if (!this.invitation.opened() || this.invitation.stage() !== InviteStage.Form)
      return;
    const field = document.getElementById('invite-email');
    field?.focus();
  }

  /** Remember which tab button opened the drawer so focus can return. */
  protected openFromTab(event: Event): void
  {
    const target = event.currentTarget;
    if (target instanceof HTMLButtonElement)
      this.open(target);
  }

  /** Forward the typed address so the store can check it before sending. */
  protected emailChanged(event: Event): void
  {
    const target = event.target;
    if (target instanceof HTMLInputElement)
      this.invitation.emailChanged(target.value);
  }

  /** Pass the selected role to the invitation draft. */
  protected roleChanged(event: Event): void
  {
    const target = event.target;
    if (target instanceof HTMLSelectElement)
      this.invitation.roleChanged(target.value);
  }

  /** Keep clipboard permissions and keyboard selection with the visible form. */
  protected copy(): Promise<void>
  {
    return this.invitation.copy(writeClipboardText, this.selectForCopy.bind(this));
  }

  /** Leave the link ready to copy by hand when clipboard access fails. */
  private selectForCopy(): void
  {
    const field = document.getElementById('invitation-link');
    if (field instanceof HTMLInputElement)
    {
      field.focus();
      field.select();
    }
  }

  /** Display the link expiry in UTC so the time zone is explicit. */
  protected expiryLabel(): string
  {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', timeZoneName: 'short',
    });
    const expiry = new Date(this.invitation.expiresAt());
    return formatter.format(expiry);
  }
}
