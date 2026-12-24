/** @file Present owner appointments and step-down reviews for one organisation. */

import { ChangeDetectionStrategy, Component, input, type OnDestroy, type OnInit }
  from '@angular/core';
import type { OwnershipChange } from '@opencrane/protocol-people-ownership/types';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { ModalSheetComponent } from '../../../elements/dialogs/modal-sheet.component';
import { OwnershipStore } from '../../../../../state/people/ownership/ownership.store';
import { ScreenState } from '../../../../../state/people/members/members.types';
import {
  OwnershipReview, OwnershipRole, OwnershipStatus, type OwnershipView,
} from '../../../../../state/people/ownership/ownership.types';
import { ownershipOwnerSummary, ownershipRecordedAt,
  transferSuccessMessage } from './ownership-screen-view';

/** Connect the ownership store to the review dialog and keyboard controls. */
@Component({
  selector: 'oc-ownership-screen',
  imports: [SharedStateComponent, ModalSheetComponent],
  templateUrl: './ownership-screen.component.html',
  styleUrl: './ownership-screen.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OwnershipScreenComponent implements OnInit, OnDestroy
{
  /** Identify the organisation whose owners are shown. */
  readonly organisationName = input.required<string>();
  private readonly view: OwnershipView = {
    forgetOpener: this.forgetOpener.bind(this),
    focusOwnersHeading: this.focusOwnersHeading.bind(this),
    focusAppointmentButton: this.focusAppointmentButton.bind(this),
    focusDialogTitle,
    buttonHasFocus,
    transferSuccessMessage,
  };
  protected readonly listStates = ScreenState;
  protected readonly roles = OwnershipRole;
  protected readonly reviews = OwnershipReview;
  protected readonly statuses = OwnershipStatus;
  protected readonly store = new OwnershipStore(this.view);
  protected focusTarget: HTMLButtonElement | undefined;
  private openedBy: HTMLButtonElement | undefined;

  /** Get the latest owners before offering any changes. */
  ngOnInit(): void
  {
    void this.store.start();
  }

  /** Cancel pending reads and changes when the page closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Remember the appointment button only if its form opens. */
  protected openTransfer(button: HTMLButtonElement): void
  {
    if (this.store.openTransfer())
      this.rememberOpener(button);
  }

  /** Keep the correction button available when revisiting a refused successor. */
  protected chooseAnotherOwner(button: HTMLButtonElement): void
  {
    if (this.store.chooseAnotherOwner())
      this.rememberOpener(button);
  }

  /** Keep the step-down button available when the person cancels. */
  protected openStepDown(button: HTMLButtonElement): void
  {
    if (this.store.openStepDown())
      this.rememberOpener(button);
  }

  /** Return focus only when the review can be dismissed. */
  protected closeReview(): void
  {
    if (this.store.closeReview())
      this.returnFocus();
  }

  /** Keep the original button for both dialog dismissal and keyboard navigation. */
  private rememberOpener(button: HTMLButtonElement): void
  {
    this.openedBy = button;
    this.focusTarget = button;
  }

  /** Release both references when the previous action is no longer available. */
  private forgetOpener(): void
  {
    this.openedBy = undefined;
    this.focusTarget = undefined;
  }

  /** Read a successor ID only from the text field used to appoint an owner. */
  protected successorIdChanged(event: Event): void
  {
    const inputField = event.target;
    if (!(inputField instanceof HTMLInputElement))
      return;
    this.store.editSuccessor(inputField.value);
  }

  /** Open the review from the keyboard without submitting the change. */
  protected reviewFromEnter(event: Event): void
  {
    event.preventDefault();
    this.store.prepareTransfer();
  }

  /** Name the action being reviewed for the dialog heading. */
  protected reviewTitle(): string
  {
    if (this.store.review() === OwnershipReview.EnterSuccessor)
      return 'Appoint an owner';
    if (this.store.review() === OwnershipReview.ConfirmSuccessor)
      return 'Review successor';
    if (this.store.review() === OwnershipReview.StepDown)
      return 'Step down as owner?';
    return 'Review ownership change';
  }

  /** Explain the effect of the selected ownership action before confirmation. */
  protected reviewDescription(): string
  {
    if (this.store.review() === OwnershipReview.ConfirmSuccessor) {
      const successorId = this.store.successorId();
      return `Appoint ${successorId.trim()} as an owner?`;
    }
    return '';
  }

  /** List the saved names of the current owners for review. */
  protected ownerNames(): string
  {
    const names: string[] = [];
    for (const owner of this.store.owners())
      names.push(owner.displayName);
    return names.join(' and ');
  }

  /** Identify the owners who will remain if the viewer steps down. */
  protected otherOwnerSummary(): string
  {
    const names: string[] = [];
    for (const owner of this.store.owners()) {
      if (!this.store.ownerMatchesViewer(owner))
        names.push(owner.displayName);
    }
    if (names.length === 1)
      return `${names[0]} stays an Owner`;
    return `${names.join(' and ')} remain Owners`;
  }

  /** Choose a visual indication for the current outcome. */
  protected stateMark(): string
  {
    if (this.store.statusKind() === OwnershipStatus.Confirmed)
      return '✓';
    if (this.store.statusKind() === OwnershipStatus.Refused)
      return '×';
    return '!';
  }

  /** Show the time the server recorded this change. */
  protected formattedRecordedAt(change: OwnershipChange | undefined): string
  {
    return ownershipRecordedAt(change);
  }

  /** Display the owner count for the organisation being managed. */
  protected ownerSummary(): string
  {
    return ownershipOwnerSummary(this.organisationName(), this.store.ownershipReady(),
      this.store.owners().length);
  }

  /** Return the person to the action they used to open the form. */
  private returnFocus(): void
  {
    const target = this.openedBy;
    this.openedBy = undefined;
    if (target?.isConnected)
      target.focus();
  }

  /** Focus the appointment action when it is available. */
  private focusAppointmentButton(): void
  {
    const button = document.getElementById('appoint-owner');
    button?.focus();
  }

  /** Focus the list heading after a change to the available actions. */
  private focusOwnersHeading(): void
  {
    const heading = document.getElementById('ownership-heading');
    heading?.focus();
  }
}

/** Place keyboard focus on the title of the open ownership dialog. */
function focusDialogTitle(): void
{
  document.querySelector<HTMLDialogElement>('dialog[open] h2')?.focus();
}

/** Only move focus after a retry when the person is still on a button. */
function buttonHasFocus(): boolean
{
  return document.activeElement instanceof HTMLButtonElement;
}
