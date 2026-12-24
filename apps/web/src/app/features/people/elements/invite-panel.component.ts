import {
  ChangeDetectionStrategy, Component, input, output, type OnDestroy,
} from '@angular/core';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { HingeDrawerComponent } from '../../../elements/dialogs/hinge-drawer.component';
import { InviteStage } from '../../../../../state/people/invite.types';
import { InviteStore } from '../../../../../state/people/invite.store';

@Component({
  selector: 'oc-invite-panel',
  imports: [HingeDrawerComponent, SharedStateComponent],
  templateUrl: './invite-panel.component.html',
  styleUrls: ['./people.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvitePanelComponent implements OnDestroy
{
  protected readonly stages = InviteStage;
  readonly allowed = input(false);
  readonly selectedTab = input('members');
  readonly accessLost = output<number>();
  readonly showInvitations = output<void>();
  protected readonly invitation = new InviteStore(
    this.allowed, this.accessLost.emit.bind(this.accessLost),
    this.showInvitations.emit.bind(this.showInvitations),
  );
  readonly unavailable = this.invitation.unavailable;
  protected opener?: HTMLButtonElement;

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
    if (!this.invitation.open())
      return;
    this.opener = button;
    requestAnimationFrame(this.focusForm.bind(this));
  }

  /** Focus the email field if the drawer is still showing the form. */
  private focusForm(): void
  {
    if (!this.invitation.opened() || this.invitation.stage() !== InviteStage.Form)
      return;
    document.getElementById('invite-email')?.focus();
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
    return this.invitation.copy(this.writeLink.bind(this), this.selectForCopy.bind(this));
  }

  /** Use the browser clipboard for an explicit copy action. */
  private writeLink(value: string): Promise<void>
  {
    return navigator.clipboard.writeText(value);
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
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', timeZoneName: 'short',
    }).format(new Date(this.invitation.expiresAt()));
  }
}
