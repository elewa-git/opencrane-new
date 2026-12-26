/** @file Guide the creation of a shared assistant for one group. */

import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild,
  type OnDestroy, type OnInit } from '@angular/core';
import type {
  SharedAssistantGrant, SharedAssistantRow,
} from '@opencrane/protocol-agents-shared/types';
import { ComputerStatus } from '@opencrane/protocol-computers-inventory/status';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import {
  accessChangedMessage, PeopleNotice,
} from '../../../../../state/people/people.types';
import { PendingStage, type SharedAssistantView }
  from '../../../../../state/people/shared-assistants/shared-assistant-admin.types';
import { SharedAssistantAdminStore }
  from '../../../../../state/people/shared-assistants/shared-assistant-admin.store';
import { GrantResource } from '../../../../../state/access/resource.types';

/** Connect the assistant form and review dialog to the group draft. */
@Component({
  selector: 'oc-shared-assistant-admin',
  imports: [SharedStateComponent, OverlayPanelComponent],
  templateUrl: './shared-assistant-admin.component.html', styleUrl: './shared-assistant-admin.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush })
export class SharedAssistantAdminComponent implements OnInit, OnDestroy
{
  protected readonly stages = PendingStage;
  protected readonly notices = PeopleNotice;
  protected readonly accessChangedMessage = accessChangedMessage;
  protected readonly unnamedGroup = 'Group';
  protected readonly sendingLabel = 'Sending…';
  protected readonly cancelLabel = 'Cancel';
  /** Identify the group that will own the assistant. */
  readonly groupId = input.required<string>();
  protected readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  protected readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
  protected readonly statusButton = viewChild<ElementRef<HTMLButtonElement>>('statusButton');
  protected readonly reviewButton = viewChild<ElementRef<HTMLButtonElement>>('reviewButton');
  private readonly view: SharedAssistantView = {
    clearNameField: this.clearNameField.bind(this),
    focusPendingStatus: this.focusPendingStatus.bind(this),
    focusHeading: this.focusHeading.bind(this),
    focusNameField: this.focusNameField.bind(this),
  };
  protected readonly store = new SharedAssistantAdminStore(this.groupId, this.view);

  /** Read available choices before presenting the review. */
  ngOnInit(): void
  {
    void this.store.load();
  }

  /** Cancel requests when the person leaves assistant administration. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Pass the typed name to the draft for this group. */
  protected setName(event: Event): void
  {
    this.store.setName(readInputValue(event));
  }

  /** Pass the paying group only when a selection changes. */
  protected setPayer(event: Event): void
  {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement))
      return;
    this.store.setPayer(select.value);
  }

  /** Pass the selected permission and checkbox value together. */
  protected toggleGrant(event: Event, grant: SharedAssistantGrant): void
  {
    const checkbox = event.target;
    if (!(checkbox instanceof HTMLInputElement))
      return;
    this.store.toggleGrant(checkbox.checked, grant);
  }

  /** Clear the original input after the server confirms the change. */
  private clearNameField(): void
  {
    const nameField = this.nameField()?.nativeElement;
    if (nameField)
      nameField.value = '';
  }

  /** Use the same resource label when choosing and reviewing assistant permissions. */
  protected grantLabel(grant: SharedAssistantGrant): string
  {
    if (grant.resourceType === GrantResource.Model)
      return 'Model';
    return 'Tool server';
  }

  /** Show the lifecycle state returned for the assistant. */
  protected stateLabel(row: SharedAssistantRow): string
  {
    if (row.status === ComputerStatus.ready)
      return 'Ready';
    if (row.status === ComputerStatus.claiming || row.status === ComputerStatus.starting)
      return 'Setting up';
    if (row.status === ComputerStatus.lost)
      return 'Computer lost';
    if (row.status === ComputerStatus.retired)
      return 'Removed';
    return 'Paused';
  }

  /** Explain the assistant’s current availability without guessing a queue position. */
  protected stateDetail(row: SharedAssistantRow): string
  {
    if (row.status === ComputerStatus.lost)
    {
      return 'The computer was lost. This page cannot report a failed setup or offer a retry.';
    }
    if (row.status === ComputerStatus.retired)
      return 'The assistant was removed.';
    if (row.busy)
      return 'One computer serves one run at a time.';
    return '';
  }

  /** Focus the available status action after an uncertain reply. */
  private focusPendingStatus(): void
  {
    if (this.store.error())
    {
      this.focusNameField();
      return;
    }
    const button = this.statusButton()?.nativeElement;
    if (button)
    {
      button.focus();
      return;
    }
    this.focusHeading();
  }

  /** Return keyboard focus to the page when a control disappears. */
  private focusHeading(): void
  {
    const heading = this.heading();
    heading?.nativeElement.focus();
  }

  /** Place the cursor in the name field for the next draft. */
  private focusNameField(): void
  {
    const input = this.nameField();
    input?.nativeElement.focus();
  }
}

/** Use the value of the form control that sent the event. */
function readInputValue(event: Event): string
{
  const target = event.target;
  if (!(target instanceof HTMLInputElement))
    return '';
  return target.value;
}
