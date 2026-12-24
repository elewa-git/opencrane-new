/** @file Guide an owner through a transfer or step down and confirm the result. */

import { bothProjectionsCurrent } from '../../projections';
import { signal } from '@angular/core';
import { isRecordId } from '@opencrane/protocol-record-ids';
import { OwnershipAction } from '@opencrane/protocol-people-ownership';
import type {
  OwnershipCommand, OwnershipChange, OwnershipOwner, OwnershipResponse,
} from '@opencrane/protocol-people-ownership/types';
import { fetchOwnership, fetchOwnershipChange, sendOwnershipCommand } from './ownership-api';
import { OwnershipResult } from './ownership.types';

type ScreenState = 'loading' | 'ready' | 'failed' | 'access';
type ReviewKind = 'transfer_entry' | 'transfer_review' | 'step_down' | undefined;
type PendingOwnershipChange = {
  commandId: string;
  action: OwnershipCommand['action'];
  successorId: string | undefined;
  expectedSequence: number;
  receiptSeen: boolean;
};

/** Keep focus changes and wording in the ownership screen. */
export type OwnershipView = {
  /** Stop returning focus to a control that is no longer available. */
  forgetOpener: () => void;
  /** Return to the owner list when a review ends. */
  focusOwnersHeading: () => void;
  /** Return to the control that starts another appointment. */
  focusAppointmentButton: () => void;
  /** Announce the new review when its dialog appears. */
  focusDialogTitle: () => void;
  /** Check whether a change would move focus away from the active button. */
  buttonHasFocus: () => boolean;
  /** Name the new owner using the confirmed change and the latest list. */
  transferSuccessMessage: (change: OwnershipChange | undefined, owners: OwnershipOwner[]) => string;
};

/** Keep the selected successor and the last checked owners during a review. */
export class OwnershipStore {
  private readonly view: OwnershipView;
  private readonly request = new AbortController();
  private ownershipReadNumber = 0;
  private pendingChange: PendingOwnershipChange | undefined;

  private readonly stateValue = signal<ScreenState>('loading');
  private readonly ownersValue = signal<OwnershipOwner[]>([]);
  private readonly viewerValue = signal<OwnershipResponse['viewer'] | undefined>(undefined);
  private readonly sequenceValue = signal(0);
  private readonly ownershipReadyValue = signal(false);
  private readonly reviewValue = signal<ReviewKind>(undefined);
  private readonly successorIdValue = signal('');
  private readonly statusKindValue = signal<'none' | 'applying' | 'unknown' | 'confirmed'
    | 'conflict' | 'last_owner' | 'refused'>('none');
  private readonly statusMessageValue = signal('');
  private readonly statusDetailValue = signal('');
  private readonly recordedChangeValue = signal<OwnershipChange | undefined>(undefined);
  private readonly checkingValue = signal(false);
  private readonly readingValue = signal(false);
  private readonly sendingValue = signal(false);
  private readonly transferErrorValue = signal('');
  private readonly refusedSuccessorIdValue = signal('');

  /** Tell the screen which owner details are available. */
  readonly state = this.stateValue.asReadonly();
  /** List the current owners returned by the service. */
  readonly owners = this.ownersValue.asReadonly();
  /** Identify the caller's role in the last checked response. */
  readonly viewer = this.viewerValue.asReadonly();
  /** Match an appointment or step-down to the reviewed list. */
  readonly sequence = this.sequenceValue.asReadonly();
  /** Wait until the service allows an ownership change to be reviewed. */
  readonly ownershipReady = this.ownershipReadyValue.asReadonly();
  /** Determine which change is being considered. */
  readonly review = this.reviewValue.asReadonly();
  /** Identify the member proposed as a new owner. */
  readonly successorId = this.successorIdValue.asReadonly();
  /** Select the appropriate result or recovery action. */
  readonly statusKind = this.statusKindValue.asReadonly();
  /** Explain what happened to the ownership change. */
  readonly statusMessage = this.statusMessageValue.asReadonly();
  /** Describe how the result affects the caller. */
  readonly statusDetail = this.statusDetailValue.asReadonly();
  /** Retain the confirmed change while the owner list catches up. */
  readonly recordedChange = this.recordedChangeValue.asReadonly();
  /** Prevent overlapping requests for the same result. */
  readonly checking = this.checkingValue.asReadonly();
  /** Indicate when the current owners are being refreshed. */
  readonly reading = this.readingValue.asReadonly();
  /** Keep another submission from replacing the active command. */
  readonly sending = this.sendingValue.asReadonly();
  /** Explain what must change before an appointment can proceed. */
  readonly transferError = this.transferErrorValue.asReadonly();
  /** Remember which proposed successor the service refused. */
  readonly refusedSuccessorId = this.refusedSuccessorIdValue.asReadonly();

  /** Let the page restore keyboard focus and display the confirmed successor. */
  constructor(view: OwnershipView) {
    this.view = view;
  }

  /** Require the first owner list before enabling changes. */
  start(): Promise<void> {
    return this.readOwnership(true);
  }

  /** Cancel pending reads and changes when the page closes. */
  close(): void {
    this.request.abort();
  }

  /** Reload the owner list without repeating a pending change. */
  async refresh(): Promise<void> {
    if (!this.canRefreshOwners()) return;
    await this.readOwnership(false);
  }

  /** Allow a new owner read during an uncertain change, never while another read runs. */
  canRefreshOwners(): boolean {
    if (this.state() === 'access' || this.reading()) return false;
    if (!this.hasPendingChange()) return true;
    return this.statusKind() === 'unknown';
  }

  /** Start an appointment with a blank successor ID. */
  openTransfer(): boolean {
    return this.openTransferFor('');
  }

  /** Keep the refused successor’s ID available for correction. */
  chooseAnotherOwner(): boolean {
    return this.openTransferFor(this.refusedSuccessorId());
  }

  /** Begin a new review only while the current owner can make another change. */
  private openTransferFor(successorId: string): boolean {
    if (this.hasPendingChange() || !this.canManage()) return false;
    this.successorIdValue.set(successorId);
    this.transferErrorValue.set('');
    this.statusKindValue.set('none');
    this.statusMessageValue.set('');
    this.statusDetailValue.set('');
    this.reviewValue.set('transfer_entry');
    return true;
  }

  /** Check the entered ID before showing the appointment for review. */
  prepareTransfer(): void {
    const successorId = this.successorId().trim();
    if (!this.validMemberId(successorId) || this.hasPendingChange()) return;
    if (this.owners().some(ownerMatchesMemberId(successorId))) {
      this.transferErrorValue.set('This person is already an owner. Choose someone else.');
      this.recordedChangeValue.set(undefined);
      this.statusKindValue.set('conflict');
      this.statusMessageValue.set('This person is already an owner');
      this.statusDetailValue.set('Choose an active member who is not already an owner.');
      return;
    }
    this.transferErrorValue.set('');
    this.reviewValue.set('transfer_review');
    this.focusReviewTitle();
  }

  /** Offer confirmation only when this owner can step down. */
  openStepDown(): boolean {
    if (this.hasPendingChange() || !this.canStepDown()) return false;
    this.reviewValue.set('step_down');
    return true;
  }

  /** Allow focus to return after closing a review with no request in flight. */
  closeReview(): boolean {
    if (this.sending()) return false;
    this.reviewValue.set(undefined);
    return true;
  }

  /** Keep the typed successor ID while refreshing the current owners. */
  editSuccessor(value: string): void {
    this.successorIdValue.set(value);
  }

  /** Use the reviewed successor and owner list position for one appointment. */
  async confirmTransfer(): Promise<void> {
    const successorId = this.successorId().trim();
    if (!this.validMemberId(successorId) || this.hasPendingChange()) return;
    const pendingChange = this.createPendingChange(OwnershipAction.Transfer, successorId);
    // Close the review before sending so the person cannot confirm the same draft twice.
    this.reviewValue.set(undefined);
    await this.sendChange(pendingChange);
  }

  /** Submit one confirmed request to give up the current owner’s role. */
  async confirmStepDown(): Promise<void> {
    if (!this.canStepDown() || this.hasPendingChange()) return;
    const pendingChange = this.createPendingChange(OwnershipAction.StepDown, undefined);
    this.reviewValue.set(undefined);
    await this.sendChange(pendingChange);
  }

  /** Find the original request and refresh owners without sending another change. */
  async checkStatus(): Promise<void> {
    // Check status is a GET. It must never repeat the ownership command.
    const pendingChange = this.pendingChange;
    if (!pendingChange || this.checking()) return;
    this.checkingValue.set(true);
    const result = await fetchOwnershipChange(pendingChange.commandId, this.request.signal);
    this.checkingValue.set(false);
    if (this.request.signal.aborted || this.pendingChange !== pendingChange) return;
    if (result.kind === OwnershipResult.AccessChanged)
    {
      this.clearForAccessChange();
      return;
    }
    if (result.kind !== OwnershipResult.Ok)
    {
      if (result.kind === OwnershipResult.NotFound)
      {
        this.statusKindValue.set('unknown');
        this.statusMessageValue.set('The server has no record of this change yet');
        this.statusDetailValue.set('The first request may still arrive. Check again, or reload to see ' +
          'the current owners before sending anything again.');
        return;
      }
      if (pendingChange.receiptSeen) {
        this.statusKindValue.set('applying');
        this.statusMessageValue.set('The change was recorded, but its status is unavailable');
        this.statusDetailValue.set('Check status again before starting another ownership change.');
        return;
      }
      this.statusKindValue.set('unknown');
      this.statusMessageValue.set('We could not tell whether this change was recorded');
      this.statusDetailValue.set(this.unknownDetail());
      return;
    }
    // Keep the confirmed command receipt separate from later status-read failures.
    pendingChange.receiptSeen = true;
    this.recordedChangeValue.set(result.value);
    const projection = result.value.projection;
    if (!bothProjectionsCurrent(projection)) {
      this.statusKindValue.set('applying');
      this.statusMessageValue.set('The change was recorded. Waiting for ownership records to update.');
      this.statusDetailValue.set('Check status again to see when both records are current.');
      return;
    }
    await this.confirmFromReceipt(pendingChange, result.value);
  }

  /** Offer changes only to the current owner when ownership is ready. */
  canManage(): boolean {
    return this.ownershipReady() && this.viewer()?.role === 'owner';
  }

  /** Keep at least one owner in place when the viewer steps down. */
  canStepDown(): boolean {
    return this.canManage() && this.owners().length > 1 && !this.hasPendingChange();
  }

  /** Prevent another change while the first still needs confirmation. */
  hasPendingChange(): boolean {
    return this.pendingChange !== undefined;
  }

  /** Accept only the record ID format used for member lookups. */
  readonly validMemberId = isRecordId;

  /** Show an ID error only after the person has entered a value. */
  showInvalidMemberId(): boolean {
    const memberId = this.successorId().trim();
    return memberId.length > 0 && !this.validMemberId(memberId);
  }

  /** Mark the person looking at their own place on the owner list. */
  ownerMatchesViewer(owner: OwnershipOwner): boolean {
    return owner.memberId === this.viewer()?.memberId;
  }

  /** Keep the command ID available while the outcome is uncertain. */
  pendingReference(): string {
    return this.pendingChange?.commandId ?? '';
  }

  /** Keep the typed ID when returning from review to the form. */
  backToTransferEntry(): void {
    this.reviewValue.set('transfer_entry');
    this.transferErrorValue.set('');
    this.focusReviewTitle();
  }

  /** Keep the original command and owner list position separate from the editable form. */
  private createPendingChange(
    action: PendingOwnershipChange['action'],
    successorId: string | undefined,
  ): PendingOwnershipChange {
    const pendingChange: PendingOwnershipChange = {
      commandId: crypto.randomUUID(),
      action,
      successorId,
      expectedSequence: this.sequence(),
      receiptSeen: false,
    };
    this.pendingChange = pendingChange;
    this.refusedSuccessorIdValue.set('');
    // Keep this record until a current status read and owner list prove the change is complete.
    this.recordedChangeValue.set(undefined);
    this.statusKindValue.set('none');
    this.statusMessageValue.set('');
    this.statusDetailValue.set('');
    return pendingChange;
  }

  /** Send the reviewed command once and keep its reference if confirmation is missing. */
  private async sendChange(pendingChange: PendingOwnershipChange): Promise<void> {
    this.sendingValue.set(true);
    const command = this.commandFor(pendingChange);
    const result = await sendOwnershipCommand(command, this.request.signal);
    this.sendingValue.set(false);
    if (this.request.signal.aborted || this.pendingChange !== pendingChange) return;
    if (result.kind === OwnershipResult.AccessChanged)
    {
      this.clearForAccessChange();
      return;
    }
    if (result.kind === OwnershipResult.LastOwner)
    {
      this.pendingChange = undefined;
      this.statusKindValue.set('last_owner');
      this.statusMessageValue.set('You are the last owner');
      this.statusDetailValue.set('Appoint another owner before stepping down.');
      return;
    }
    if (result.kind === OwnershipResult.Conflict)
    {
      this.pendingChange = undefined;
      this.statusKindValue.set('conflict');
      this.setConflictMessage(result.reason);
      return;
    }
    if (result.kind === OwnershipResult.Refused)
    {
      this.pendingChange = undefined;
      await this.showRefusal(result.reason, pendingChange);
      return;
    }
    if (result.kind === OwnershipResult.Invalid)
    {
      this.pendingChange = undefined;
      this.statusKindValue.set('refused');
      this.statusMessageValue.set('The ownership change was not sent');
      this.statusDetailValue.set('Nothing was recorded. Check the details and try again.');
      return;
    }
    if (result.kind !== OwnershipResult.Ok)
    {
      this.showUnknownResult();
      return;
    }
    pendingChange.receiptSeen = true;
    this.recordedChangeValue.set(result.value);
    this.statusKindValue.set('applying');
    this.statusMessageValue.set('The change was recorded. Waiting for ownership records to update.');
    this.statusDetailValue.set('Check status to read the original change. This will not send it again.');
    await this.checkStatus();
  }

  /** Include a successor only when the action appoints another owner. */
  private commandFor(pendingChange: PendingOwnershipChange): OwnershipCommand
  {
    if (pendingChange.action === OwnershipAction.Transfer)
    {
      return {
        action: OwnershipAction.Transfer,
        commandId: pendingChange.commandId,
        expectedSequence: pendingChange.expectedSequence,
        successorId: pendingChange.successorId ?? '',
      };
    }
    return {
      action: OwnershipAction.StepDown,
      commandId: pendingChange.commandId,
      expectedSequence: pendingChange.expectedSequence,
    };
  }

  /** Check the saved result against the current owners before showing success. */
  private async confirmFromReceipt(
    pendingChange: PendingOwnershipChange,
    change: OwnershipChange,
  ): Promise<void> {
    this.ownershipReadNumber += 1;
    const readNumber = this.ownershipReadNumber;
    const result = await fetchOwnership(this.request.signal);
    if (this.request.signal.aborted || this.pendingChange !== pendingChange ||
        readNumber !== this.ownershipReadNumber) return;
    if (result.kind === OwnershipResult.AccessChanged)
    {
      this.clearForAccessChange();
      return;
    }
    if (result.kind !== OwnershipResult.Ok)
    {
      this.statusKindValue.set('applying');
      this.statusMessageValue.set('The change was recorded, but the owner list is not available yet');
      this.statusDetailValue.set('Check status again before starting another ownership change.');
      return;
    }
    this.applyOwnership(result.value);
    this.statusKindValue.set('confirmed');
    this.recordedChangeValue.set(change);
    if (pendingChange.action === OwnershipAction.Transfer)
    {
      const message = this.view.transferSuccessMessage(this.recordedChange(), this.owners());
      this.statusMessageValue.set(message);
      this.statusDetailValue.set('You remain an owner.');
      this.moveFocusToOpenedAction();
    } else {
      this.statusMessageValue.set('You are now an Admin');
      this.statusDetailValue.set('Another owner remains in place.');
      this.moveFocusToOwnersHeading();
    }
    this.pendingChange = undefined;
  }

  /** Ignore obsolete owner lists while clearing details if access is lost. */
  private async readOwnership(initialLoad: boolean): Promise<void> {
    this.ownershipReadNumber += 1;
    const readNumber = this.ownershipReadNumber;
    const retryingFailedRead = this.state() === 'failed';
    this.readingValue.set(true);
    const result = await fetchOwnership(this.request.signal);
    this.readingValue.set(false);
    if (this.request.signal.aborted || readNumber !== this.ownershipReadNumber) return;
    if (result.kind === OwnershipResult.AccessChanged)
    {
      this.clearForAccessChange();
      return;
    }
    if (result.kind !== OwnershipResult.Ok)
    {
      this.stateValue.set('failed');
      if (initialLoad || this.statusKind() === 'none') {
        this.statusMessageValue.set('Owners are unavailable right now');
      }
      return;
    }
    this.applyOwnership(result.value);
    this.stateValue.set('ready');
    if (retryingFailedRead && this.view.buttonHasFocus()) {
      this.view.focusOwnersHeading();
      this.statusMessageValue.set('Owners loaded');
    }
    if (!initialLoad && (this.statusKind() === 'conflict' ||
        this.statusKind() === 'last_owner')) {
      this.statusKindValue.set('none');
    }
  }

  /** Update the list, viewer and position together from one checked reply. */
  private applyOwnership(response: OwnershipResponse): void {
    this.ownersValue.set(response.owners);
    this.viewerValue.set(response.viewer);
    this.sequenceValue.set(response.sequence);
    this.ownershipReadyValue.set(response.ready);
  }

  /** Keep the original command available for a read-only status check. */
  private showUnknownResult(): void {
    this.statusKindValue.set('unknown');
    this.statusMessageValue.set('We could not tell whether this change was recorded');
    this.statusDetailValue.set(this.unknownDetail());
  }

  /** Explain which saved change prevented the requested action. */
  private setConflictMessage(reason: string | undefined): void {
    if (reason === 'already_owner') {
      this.statusMessageValue.set('This person is already an owner');
      this.statusDetailValue.set('Refresh the owner list before choosing someone else.');
      return;
    }
    if (reason === 'command_id_reused') {
      this.statusMessageValue.set('This change reference has already been used');
      this.statusDetailValue.set('No new change was recorded. Refresh the owner list before trying again.');
      return;
    }
    this.statusMessageValue.set('Another ownership change happened first');
    this.statusDetailValue.set('Refresh the owner list and review the change again.');
  }

  /** Move keyboard focus after the next part of the review appears. */
  private focusReviewTitle(): void {
    globalThis.setTimeout(this.view.focusDialogTitle, 0);
  }

  /** Explain how to check the original command while its result remains uncertain. */
  private unknownDetail(): string {
    const successorId = this.pendingChange?.successorId;
    if (successorId) {
      return `The change for member id ${successorId} may or may not have been recorded. ` +
        'Check its status before sending another change.';
    }
    return 'The ownership change may or may not have been recorded. ' +
      'Check its status before sending another change.';
  }

  /** Keep correctable input, refresh a changed role or discard details on lost access. */
  private async showRefusal(
    reason: string | undefined,
    pendingChange: PendingOwnershipChange,
  ): Promise<void> {
    this.refusedSuccessorIdValue.set('');
    if (reason === 'access_changed' || reason === 'owner_or_admin_required' ||
        reason === 'active_membership_required') {
      this.clearForAccessChange();
      return;
    }
    this.statusKindValue.set('refused');
    if (reason === 'active_successor_required') {
      const successorId = pendingChange.successorId ?? 'This person';
      this.refusedSuccessorIdValue.set(successorId);
      this.statusMessageValue.set(`${successorId} is not an active member`);
      this.statusDetailValue.set('Only an active member can become an owner. No change was recorded.');
      return;
    }
    if (reason === 'owner_required') {
      this.statusMessageValue.set('You are no longer an owner');
      this.statusDetailValue.set('The page is checking your current role before showing owner controls.');
      this.ownersValue.set([]);
      this.viewerValue.set(undefined);
      this.ownershipReadyValue.set(false);
      await this.readOwnership(false);
      if (this.state() === 'ready' && this.viewer()?.role === 'admin') {
        this.statusDetailValue.set('The owner list shows your Admin role. Admins cannot change owners.');
      }
      this.moveFocusToOwnersHeading();
      return;
    }
    this.statusMessageValue.set('The server refused this ownership change');
    this.statusDetailValue.set('No ownership change was recorded.');
  }

  /** Remove private owner details and prevent further changes after access ends. */
  private clearForAccessChange(): void {
    this.ownershipReadNumber += 1;
    this.ownersValue.set([]);
    this.viewerValue.set(undefined);
    this.ownershipReadyValue.set(false);
    this.recordedChangeValue.set(undefined);
    this.pendingChange = undefined;
    this.reviewValue.set(undefined);
    this.stateValue.set('access');
    this.statusMessageValue.set('Your access changed');
    this.statusDetailValue.set('Sign in again, or ask an Owner to restore your access.');
  }

  /** Return to the list when the previous action is no longer available. */
  private moveFocusToOwnersHeading(): void {
    this.view.forgetOpener();
    globalThis.setTimeout(this.view.focusOwnersHeading, 50);
  }

  /** Move focus once the original button is available again. */
  private moveFocusToOpenedAction(): void {
    globalThis.setTimeout(this.view.focusAppointmentButton, 50);
  }
}

/** Identify the owner named by the saved membership record. */
export function ownerMatchesMemberId(memberId: string): (owner: OwnershipOwner) => boolean
{
  /** Compare ids because two owners may have the same display name. */
  function matches(owner: OwnershipOwner): boolean
  {
    return owner.memberId === memberId;
  }
  return matches;
}
