/** @file Show a member’s saved accounts and confirm requests to revoke access. */

import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild, type OnDestroy, type OnInit } from '@angular/core';
import { ProfileStatus, ToolListState } from '../../../../../../state/tools/personal/my-tools.types';
import { ToolConnectionsStore } from '../../../../../../state/tools/personal/connections/tool-connections.store';
import { KeyAssistantsComponent } from '../credentials/key-assistants.component';
import { PersonalKeyComponent } from '../credentials/personal-key.component';

/** Show the saved accounts and keep focus inside a revocation review. */
@Component({
  selector: 'oc-tool-connections',
  imports: [PersonalKeyComponent, KeyAssistantsComponent],
  templateUrl: './tool-connections.component.html',
  styleUrl: './tool-connections.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolConnectionsComponent implements OnInit, OnDestroy
{
  protected readonly ProfileStatus = ProfileStatus;

  /** Name the tool whose profiles the member has opened. */
  readonly serverId = input.required<string>();
  /** Identify the tool in the revocation dialog. */
  readonly name = input.required<string>();
  /** Open the account form for a tool that needs a connection. */
  readonly startConnecting = input(false);
  /** Keep revocation available even when a new sign-in is unavailable. */
  readonly canConnect = input(true);
  /** Tell the surrounding page to check the latest connection status. */
  readonly changed = output();
  /** Open the confirmation only when a checked profile can be revoked. */
  private readonly review = viewChild<ElementRef<HTMLDialogElement>>('review');
  /** Read the confirmation question when the dialog opens. */
  private readonly reviewHeading = viewChild<ElementRef<HTMLHeadingElement>>('reviewHeading');
  /** Return to the same button when the member cancels. */
  private readonly reviewOpener = viewChild<ElementRef<HTMLButtonElement>>('reviewOpener');
  /** Use the same display states as the profile list. */
  protected readonly ToolListState = ToolListState;
  /** Keep one selected profile and one pending reference for this visit. */
  protected readonly store = new ToolConnectionsStore(
    this.serverId, this.startConnecting, this.changed.emit.bind(this.changed), this.closeReview.bind(this),
  );

  /** Start once the tool and the initial connection choice are available. */
  ngOnInit(): void
  {
    this.store.start();
  }

  /** Stop requests and close any dialog when this panel disappears. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Pass the typed filter to the store only for a text input. */
  protected searchChanged(event: Event): void
  {
    const target = event.target;
    if (target instanceof HTMLInputElement)
    {
      this.store.searchChanged(target.value);
    }
  }

  /** Focus the warning only when a checked profile has no pending change. */
  protected reviewRevoke(): void
  {
    if (!this.store.detail() || this.store.pendingReference())
    {
      return;
    }
    const dialog = this.review()?.nativeElement;
    dialog?.showModal();
    const heading = this.reviewHeading()?.nativeElement;
    heading?.focus();
  }

  /** Restore the button that opened the warning when the member cancels. */
  protected cancelReview(): void
  {
    this.closeReview();
    const opener = this.reviewOpener()?.nativeElement;
    opener?.focus();
  }

  /** Close an open dialog after confirmation, cancellation or loss of access. */
  private closeReview(): void
  {
    const dialog = this.review()?.nativeElement;
    if (dialog?.open)
    {
      dialog.close();
    }
  }
}
