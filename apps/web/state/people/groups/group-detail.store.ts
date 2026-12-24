/** @file Follow one group's membership changes until the directory and access agree. */

import { computed, signal, type Signal } from '@angular/core';
import type { SharedStateKind } from '@opencrane/protocol';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { fetchGroup, followChange, sendAddMember, sendRemoveMember } from './requests/groups-api';
import {
  GroupReply, MembershipAction, type MembershipChange, type Outcome, type PendingChange,
} from './requests/groups.types';
import type { MemberDirectory } from '../members/search/member-search.types';
import type { ScreenState } from '../members/members.types';
import { checkTimeLabel } from '../group-wording';

type GroupNotice = SharedStateKind | 'applying' | 'confirmed' | 'refused' | 'removed';
type ActionState = 'idle' | 'applying' | 'unknown' | 'conflict' | 'refused' | 'confirmed';
type Member = GroupRow['members'][number];
const ACCEPTED_REMOVAL_DETAIL = 'The server accepted the change. Its records are not current yet.';
const UNKNOWN_REMOVAL_DETAIL =
  'We could not tell whether the server recorded it. Check its status before retrying.';
const MEMBERSHIP_CHANGED_DETAIL =
  'The person may have left the organisation, or their membership may now come from ' +
  'your identity provider.';

/** Keep the last checked group and its pending command together for this visit. */
export class GroupDetailStore {
  private readonly groupId: Signal<string>;
  private readonly focusHeading: () => void;
  private readonly focusAddPanel: () => void;
  private readonly groupValue = signal<GroupRow | undefined>(undefined);
  private readonly stateValue = signal<ScreenState>('loading');
  private readonly actionStateValue = signal<ActionState>('idle');
  private readonly statusKindValue = signal<GroupNotice>('checking');
  private readonly statusMessageValue = signal('Loading group…');
  private readonly detailValue = signal('');
  private readonly reviewOpenValue = signal(false);
  private readonly addOpenValue = signal(false);
  private readonly reviewMemberValue = signal<Member | undefined>(undefined);
  private readonly pendingChangeValue = signal<PendingChange | undefined>(undefined);
  private readonly membersUnavailableValue = signal(false);
  private readonly changeReferenceValue = signal<string | undefined>(undefined);
  private readonly pollInFlightValue = signal(false);
  private readonly postInFlightValue = signal(false);
  private readonly retryAfterNotFoundValue = signal(false);

  /** Expose the latest group while the caller retains access. */
  readonly group = this.groupValue.asReadonly();
  /** Choose between group details, a retry, a missing record and lost access. */
  readonly state = this.stateValue.asReadonly();
  /** Describe the current stage of a membership change. */
  readonly actionState = this.actionStateValue.asReadonly();
  /** Choose how the page should present the result. */
  readonly statusKind = this.statusKindValue.asReadonly();
  /** Explain whether the requested change is confirmed. */
  readonly statusMessage = this.statusMessageValue.asReadonly();
  /** Give the administrator guidance for the next step. */
  readonly detail = this.detailValue.asReadonly();
  /** Show the removal review only for a selected member. */
  readonly reviewOpen = this.reviewOpenValue.asReadonly();
  /** Show the search panel for an addition. */
  readonly addOpen = this.addOpenValue.asReadonly();
  /** Identify the person the administrator intends to remove. */
  readonly reviewMember = this.reviewMemberValue.asReadonly();
  /** Keep the selected person and command together until confirmation. */
  readonly pendingChange = this.pendingChangeValue.asReadonly();
  /** Hide membership while the latest list cannot be confirmed. */
  readonly membersUnavailable = this.membersUnavailableValue.asReadonly();
  /** Show the reference needed to follow this change. */
  readonly changeReference = this.changeReferenceValue.asReadonly();
  /** Avoid a second status check during the current read. */
  readonly pollInFlight = this.pollInFlightValue.asReadonly();
  /** Block resending while the original submission is in flight. */
  readonly postInFlight = this.postInFlightValue.asReadonly();
  /** Offer the same request again only after a missing status. */
  readonly retryAfterNotFound = this.retryAfterNotFoundValue.asReadonly();
  /** Prevent a second membership change while the first remains open. */
  readonly changesBlocked = computed(this.isChangeBlocked.bind(this));
  /** Give the group page its current title. */
  readonly heading = computed(this.groupHeading.bind(this));
  /** Name the member involved in the removal review. */
  readonly reviewTitle = computed(this.removalTitle.bind(this));
  /** Show the access affected by leaving this group. */
  readonly reviewGrants = computed(this.removalGrants.bind(this));

  private readonly request = new AbortController();
  private readInFlight = false;
  private focusTimer: number | undefined;
  private draftCommand: { commandId: string; memberId: string } | undefined;
  private receiptSeen = false;

  /** Limit reads and membership commands to the selected group for this visit. */
  constructor(groupId: Signal<string>, focusHeading: () => void, focusAddPanel: () => void) {
    this.groupId = groupId;
    this.focusHeading = focusHeading;
    this.focusAddPanel = focusAddPanel;
  }

  /** Cancel reads and scheduled focus changes when leaving the group. */
  close(): void {
    this.request.abort();
    if (this.focusTimer !== undefined) globalThis.clearTimeout(this.focusTimer);
  }

  /** Avoid showing the group name when the group or access is missing. */
  private groupHeading(): string {
    if (this.state() === 'access') return 'Group details';
    if (this.state() === 'missing') return 'Group not found';
    return this.group()?.name ?? 'Group details';
  }

  /** Name the member and group so the person can check the proposed removal. */
  private removalTitle(): string {
    const member = this.reviewMember();
    const group = this.group();
    if (!member || !group) return 'Remove member?';
    return `Remove ${member.displayName} from ${group.name}?`;
  }

  /** List the group permissions to consider before confirming a removal. */
  private removalGrants(): GroupRow['access']['grants'] {
    return this.group()?.access.grants ?? [];
  }

  /** Prepare one command for a local membership the person may review. */
  openReview(member: Member): boolean {
    const group = this.group();
    if (this.changesBlocked() || !group || group.membershipSource !== 'local'
        || member.membershipSource !== 'local') return false;
    this.reviewMemberValue.set(member);
    this.draftCommand = { commandId: crypto.randomUUID(), memberId: member.memberId };
    this.reviewOpenValue.set(true);
    return true;
  }

  /** Show member search when a local group can accept another change. */
  openAdd(): void {
    const group = this.group();
    if (!group || group.membershipSource !== 'local' || this.changesBlocked()) return;
    this.addOpenValue.set(true);
    globalThis.setTimeout(this.focusAddPanel, 0);
  }

  /** Keep the selected member and command ID together for later status checks. */
  addMember(member: MemberDirectory['rows'][number]): void {
    const group = this.group();
    if (!group || group.membershipSource !== 'local' || this.changesBlocked()) return;
    const displayName = member.displayName || member.email;
    this.pendingChangeValue.set({ action: MembershipAction.Add, commandId: crypto.randomUUID(),
      memberId: member.memberId, displayName });
    this.receiptSeen = false;
    this.changeReferenceValue.set(this.pendingChange()?.commandId);
    this.actionStateValue.set('applying');
    this.statusKindValue.set('applying');
    this.statusMessageValue.set(`Adding ${displayName} to ${group.name}…`);
    this.detailValue.set('');
    void this.sendChange();
  }

  /** Discard the proposed removal when the review closes. */
  closeReview(): void {
    this.reviewOpenValue.set(false);
    this.reviewMemberValue.set(undefined);
    this.draftCommand = undefined;
  }

  /** Submit the reviewed member and command ID only once while a change is pending. */
  async confirmRemoval(): Promise<void> {
    const group = this.group();
    const member = this.reviewMember();
    const command = this.draftCommand;
    if (!group || !member || !command || this.pendingChange()) return;
    this.reviewOpenValue.set(false);
    this.pendingChangeValue.set({ action: MembershipAction.Remove, commandId: command.commandId,
      memberId: member.memberId, displayName: member.displayName });
    this.receiptSeen = false;
    this.changeReferenceValue.set(command.commandId);
    this.actionStateValue.set('applying');
    this.statusKindValue.set('applying');
    this.statusMessageValue.set(`Sending the removal request for ${member.displayName}…`);
    this.detailValue.set('');
    await this.sendChange();
  }

  /** Reload the group and dismiss a previous conflict or refusal. */
  async refresh(): Promise<void> {
    if (this.actionState() === 'conflict' || this.actionState() === 'refused') {
      await this.refreshAfterNotice();
      return;
    }
    await this.load();
  }

  /** Retry the member read after a confirmed change without resending the change. */
  async refreshMembers(): Promise<void> {
    if (!this.membersUnavailable()) return;
    await this.readAfterConfirmedChange();
  }

  /** Check the original change without overlapping a submission or another check. */
  async checkStatus(): Promise<void> {
    const pendingChange = this.pendingChange();
    if (!pendingChange || this.pollInFlight() || this.postInFlight()) return;
    this.actionStateValue.set(this.receiptSeen ? 'applying' : 'unknown');
    this.statusKindValue.set(this.receiptSeen ? 'applying' : 'unknown');
    const groupName = this.group()?.name ?? 'the group';
    if (pendingChange.action === MembershipAction.Remove)
    {
      this.statusMessageValue.set(checkingRemovalMessage(pendingChange.displayName, groupName));
    } else {
      this.statusMessageValue.set(`Checking the addition for ${pendingChange.displayName}…`);
    }
    await this.followPendingChange();
  }

  /** Resend the pending addition or removal with its original identifier. */
  async resendRemoval(): Promise<void> {
    const pendingChange = this.pendingChange();
    if (!pendingChange || this.pollInFlight() || this.postInFlight()) return;
    this.actionStateValue.set('applying');
    this.statusKindValue.set('applying');
    if (pendingChange.action === MembershipAction.Remove)
    {
      this.statusMessageValue.set(`Sending the same removal request for ${pendingChange.displayName}…`);
    } else {
      this.statusMessageValue.set(`Adding ${pendingChange.displayName} to ${this.groupName()}…`);
    }
    await this.sendChange();
  }

  /** Read the group when no change or other read is in progress. */
  async load(): Promise<void> {
    if (this.readInFlight || this.pollInFlight() || this.pendingChange()
        || this.request.signal.aborted) return;
    this.readInFlight = true;
    this.stateValue.set('loading');
    this.statusKindValue.set('checking');
    this.statusMessageValue.set('Loading group…');
    const result = await fetchGroup(this.groupId(), this.request.signal);
    this.readInFlight = false;
    if (this.request.signal.aborted) return;
    this.acceptRead(result);
  }

  /** Submit the pending membership change and follow its receipt before showing success. */
  private async sendChange(): Promise<void> {
    const pendingChange = this.pendingChange();
    if (!pendingChange || this.request.signal.aborted || this.postInFlight()
        || this.pollInFlight()) return;
    this.postInFlightValue.set(true);
    const body: MembershipChange = { action: pendingChange.action, commandId: pendingChange.commandId,
      memberId: pendingChange.memberId };
    const result = body.action === MembershipAction.Add
      ? await sendAddMember(this.groupId(), body, this.request.signal)
      : await sendRemoveMember(this.groupId(), body, this.request.signal);
    this.postInFlightValue.set(false);
    if (this.request.signal.aborted) return;
    if (result.kind === GroupReply.Ok)
    {
      this.receiptSeen = true;
      const pendingChange = this.pendingChange();
      if (pendingChange) {
        this.actionStateValue.set('applying');
        this.statusKindValue.set('applying');
        if (pendingChange.action === MembershipAction.Remove)
        {
          this.statusMessageValue.set(`Still applying the removal for ${pendingChange.displayName}`);
        } else {
          this.statusMessageValue.set(`Adding ${pendingChange.displayName} to ${this.groupName()}…`);
        }
        this.detailValue.set('The server accepted the change. Checking that its records are current.');
      }
      await this.followPendingChange();
      return;
    }
    await this.handleChangeFailure(result);
  }

  /** Check when group and access records both reflect the original command. */
  private async followPendingChange(): Promise<void> {
    const pendingChange = this.pendingChange();
    if (!pendingChange || this.request.signal.aborted) return;
    this.pollInFlightValue.set(true);
    const result = await followChange(
      this.groupId(), pendingChange.commandId, this.request.signal,
    );
    this.pollInFlightValue.set(false);
    if (this.request.signal.aborted) return;
    if (result.kind === GroupReply.AccessChanged)
    {
      this.clearForAccessChange(result.status);
      return;
    }
    if (result.kind === GroupReply.NotFound)
    {
      this.retryAfterNotFoundValue.set(true);
      this.actionStateValue.set('unknown');
      this.statusKindValue.set('unknown');
      this.statusMessageValue.set('No record of this change yet. It may still arrive.');
      this.detailValue.set('');
      return;
    }
    if (result.kind !== GroupReply.Current)
    {
      if (this.receiptSeen) {
        this.actionStateValue.set('applying');
        this.statusKindValue.set('applying');
        if (pendingChange.action === MembershipAction.Remove)
        {
          this.statusMessageValue.set(`Still applying the removal for ${pendingChange.displayName}`);
        } else {
          this.statusMessageValue.set(`Adding ${pendingChange.displayName} to ${this.groupName()}…`);
        }
        this.detailValue.set(ACCEPTED_REMOVAL_DETAIL);
      } else {
        this.actionStateValue.set('unknown');
        this.statusKindValue.set('unknown');
        this.statusMessageValue.set(pendingChange.action === MembershipAction.Remove
          ? "Couldn't confirm the removal" : "Couldn't confirm the addition");
        this.detailValue.set(UNKNOWN_REMOVAL_DETAIL);
      }
      return;
    }
    this.retryAfterNotFoundValue.set(false);
    this.actionStateValue.set('confirmed');
    this.statusKindValue.set('confirmed');
    if (pendingChange.action === MembershipAction.Remove)
    {
      this.statusMessageValue.set(`Removed ${pendingChange.displayName} from ${this.groupName()}`);
    } else {
      this.statusMessageValue.set(`Added ${pendingChange.displayName} to ${this.groupName()}`);
    }
    const checkedAt = checkTimeLabel(result.checkedAt);
    this.detailValue.set(
      `Group and access records were current when checked at ${checkedAt} UTC.`,
    );
    this.membersUnavailableValue.set(false);
    await this.readAfterConfirmedChange();
  }

  /** Separate refusals from uncertain replies so a pending change can still be checked. */
  private async handleChangeFailure(
    result: Exclude<Awaited<ReturnType<typeof sendRemoveMember>>, { kind: 'ok' }>,
  ): Promise<void> {
    if (result.kind === GroupReply.AccessChanged)
    {
      this.clearForAccessChange(result.status);
      return;
    }
    if (result.kind === GroupReply.Conflict)
    {
      this.clearPendingChange();
      this.actionStateValue.set('conflict');
      this.statusKindValue.set('failed');
      this.statusMessageValue.set('Membership changed while you were looking');
      this.detailValue.set("Refresh to see the current list. Your change wasn't applied.");
      return;
    }
    if (result.kind === GroupReply.Refused)
    {
      await this.readForRefusal();
      return;
    }
    if (result.kind === GroupReply.Invalid)
    {
      this.showRefusedRemoval('');
      return;
    }
    this.actionStateValue.set('unknown');
    this.statusKindValue.set('unknown');
    this.statusMessageValue.set(this.pendingChange()?.action === MembershipAction.Remove
      ? "Couldn't confirm the removal" : "Couldn't confirm the addition");
    this.detailValue.set(UNKNOWN_REMOVAL_DETAIL);
  }

  /** Check whether the group is still visible before explaining a refusal. */
  private async readForRefusal(): Promise<void> {
    const result = await this.readGroupOnce();
    if (this.request.signal.aborted) return;
    if (result.kind === GroupReply.AccessChanged)
    {
      this.clearForAccessChange(result.status);
      return;
    }
    if (result.kind === GroupReply.Ok)
    {
      if (!result.value) {
        this.acceptRead(result);
        this.clearPendingChange();
        return;
      }
      this.acceptGroup(result.value);
    }
    let refusalDetail = '';
    if (result.kind === GroupReply.Ok)
      refusalDetail = MEMBERSHIP_CHANGED_DETAIL;
    this.showRefusedRemoval(refusalDetail);
    this.clearPendingChange();
  }

  /** Explain which membership change the server declined. */
  private showRefusedRemoval(detail: string): void {
    this.actionStateValue.set('refused');
    this.statusKindValue.set('refused');
    this.statusMessageValue.set(this.pendingChange()?.action === MembershipAction.Add
      ? 'This addition was refused. Nothing changed.'
      : 'This removal was refused. Nothing changed.');
    this.detailValue.set(detail);
  }

  /** Clear the previous notice and show the latest group before another change. */
  private async refreshAfterNotice(): Promise<void> {
    const result = await this.readGroupOnce();
    if (this.request.signal.aborted) return;
    this.clearPendingChange();
    this.actionStateValue.set('idle');
    this.changeReferenceValue.set(undefined);
    this.retryAfterNotFoundValue.set(false);
    if (result.kind === GroupReply.AccessChanged)
    {
      this.clearForAccessChange(result.status);
      return;
    }
    this.acceptRead(result);
    this.focusHeadingSoon();
  }

  /** Refresh the member list separately from the confirmed change result. */
  private async readAfterConfirmedChange(): Promise<void> {
    const result = await this.readGroupOnce();
    if (this.request.signal.aborted) return;
    if (result.kind === GroupReply.AccessChanged)
    {
      this.clearForAccessChange(result.status);
      return;
    }
    if (result.kind !== GroupReply.Ok || !result.value)
    {
      this.membersUnavailableValue.set(true);
      this.pendingChangeValue.set(undefined);
      this.reviewMemberValue.set(undefined);
      this.focusHeadingSoon();
      return;
    }
    this.acceptGroup(result.value);
    this.membersUnavailableValue.set(false);
    this.retryAfterNotFoundValue.set(false);
    this.pendingChangeValue.set(undefined);
    this.reviewMemberValue.set(undefined);
    this.focusHeadingSoon();
  }

  /** Prevent overlapping reads from replacing one another. */
  private async readGroupOnce(): Promise<Outcome<GroupRow | undefined>> {
    if (this.readInFlight) return { kind: 'unavailable' };
    this.readInFlight = true;
    const result = await fetchGroup(this.groupId(), this.request.signal);
    this.readInFlight = false;
    return result;
  }

  /** Distinguish a missing group from a failed read or a loss of access. */
  private acceptRead(result: Outcome<GroupRow | undefined>): void {
    if (result.kind === GroupReply.Ok)
    {
      if (!result.value) {
        this.groupValue.set(undefined);
        this.stateValue.set('missing');
        this.statusKindValue.set('removed');
        this.statusMessageValue.set("This group doesn't exist or is no longer available.");
        return;
      }
      this.acceptGroup(result.value);
      this.statusMessageValue.set('Group loaded');
      return;
    }
    if (result.kind === GroupReply.AccessChanged)
    {
      this.clearForAccessChange(result.status);
      return;
    }
    this.groupValue.set(undefined);
    this.stateValue.set('failed');
    this.statusKindValue.set('failed');
    this.statusMessageValue.set('Groups are unavailable right now');
    this.detailValue.set('Nothing changed. Reading again is safe.');
  }

  /** Show the latest group or clear the details if it is missing. */
  private acceptGroup(group: GroupRow | undefined): void {
    if (!group) {
      this.groupValue.set(undefined);
      this.stateValue.set('missing');
      return;
    }
    this.groupValue.set(group);
    this.stateValue.set('ready');
  }

  /** Discard the command and selected member together to prevent a stale retry. */
  private clearPendingChange(): void {
    this.pendingChangeValue.set(undefined);
    this.receiptSeen = false;
    this.reviewMemberValue.set(undefined);
    this.draftCommand = undefined;
  }

  /** Give change messages a fallback while the group name is unavailable. */
  private groupName(): string {
    return this.group()?.name ?? 'the group';
  }

  /** Prevent overlapping changes until the previous result has been resolved. */
  private isChangeBlocked(): boolean {
    return !!this.pendingChange() || this.actionState() === 'conflict'
      || this.actionState() === 'refused';
  }

  /** Stop outstanding reads and remove private details after access is lost. */
  clearForAccessChange(status?: number): void {
    // Clear protected names and command references before a late reply can draw them again.
    this.request.abort();
    this.groupValue.set(undefined);
    this.reviewMemberValue.set(undefined);
    this.draftCommand = undefined;
    this.pendingChangeValue.set(undefined);
    this.changeReferenceValue.set(undefined);
    this.reviewOpenValue.set(false);
    this.addOpenValue.set(false);
    this.membersUnavailableValue.set(false);
    this.stateValue.set('access');
    this.actionStateValue.set('idle');
    this.statusKindValue.set('access_changed');
    this.statusMessageValue.set('Your access changed');
    this.detailValue.set(status === 401
      ? 'Group details were cleared. Your session ended. Sign in again to continue.'
      : 'Group details were cleared. Managing groups needs the Owner or Admin role.');
  }

  /** Wait for the updated page to appear before moving focus. */
  private focusHeadingSoon(): void {
    if (this.focusTimer !== undefined) globalThis.clearTimeout(this.focusTimer);
    this.focusTimer = globalThis.setTimeout(this.focusHeading, 0);
  }
}

/** Identify the person and group while the server checks the removal. */
function checkingRemovalMessage(displayName: string, groupName: string): string {
  return `Checking the removal for ${displayName} from ${groupName}…`;
}
