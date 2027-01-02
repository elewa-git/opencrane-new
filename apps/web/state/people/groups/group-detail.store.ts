/** @file Follow one group's membership changes until the directory and access agree. */

import { computed, signal, type Signal } from '@angular/core';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { fetchGroup, followChange, sendAddMember, sendRemoveMember } from './requests/groups-api';
import {
  GroupReply, MembershipAction, type GroupFailure, type MembershipChange, type Outcome,
  type PendingChange,
} from './requests/groups.types';
import { ActionState, type GroupNotice, type Member, type RemovalDraft } from './group-detail.types';
import {
  accessChangedDetail, addingMessage, applyingMessage, checkingMessage,
  confirmedMessage, refusedMessage, resendingMessage, unconfirmedMessage,
} from './group-change-messages';
import type { MemberDirectory } from '../members/search/member-search.types';
import { ScreenState } from '../../connection/reads/read-state.types';
import {
  accessChangedMessage, groupsUnavailable, MembershipSource, noGroupRecord, PeopleNotice,
} from '../people.types';
import { checkTimeLabel } from '../../presentation';

const genericHeading = 'Group details';
const groupWithoutName = 'the group';
const groupLoading = 'Loading group…';
const ACCEPTED_REMOVAL_DETAIL = 'The server accepted the change. Its records are not current yet.';
const UNKNOWN_REMOVAL_DETAIL =
  'We could not tell whether the server recorded it. Check its status before retrying.';
const MEMBERSHIP_CHANGED_DETAIL =
  'The person may have left the organisation, or their membership may now come from ' +
  'your identity provider.';

/** Keep the last checked group and its pending command together for this visit. */
export class GroupDetailStore
{
  private readonly groupId: Signal<string>;
  private readonly focusHeading: () => void;
  private readonly focusAddPanel: () => void;
  private readonly groupValue = signal<GroupRow | undefined>(undefined);
  private readonly stateValue = signal<ScreenState>(ScreenState.Loading);
  private readonly actionStateValue = signal<ActionState>(ActionState.Idle);
  private readonly statusKindValue = signal<GroupNotice>(PeopleNotice.Checking);
  private readonly statusMessageValue = signal(groupLoading);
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
  private draftCommand: RemovalDraft | undefined;
  private receiptSeen = false;

  /** Limit reads and membership commands to the selected group for this visit. */
  constructor(groupId: Signal<string>, focusHeading: () => void, focusAddPanel: () => void)
  {
    this.groupId = groupId;
    this.focusHeading = focusHeading;
    this.focusAddPanel = focusAddPanel;
  }

  /** Cancel reads and scheduled focus changes when leaving the group. */
  close(): void
  {
    this.request.abort();
    if (this.focusTimer !== undefined)
      globalThis.clearTimeout(this.focusTimer);
  }

  /** Avoid showing the group name when the group or access is missing. */
  private groupHeading(): string
  {
    if (this.state() === ScreenState.Access)
      return genericHeading;
    if (this.state() === ScreenState.Missing)
      return 'Group not found';
    return this.group()?.name ?? genericHeading;
  }

  /** Name the member and group so the person can check the proposed removal. */
  private removalTitle(): string
  {
    const member = this.reviewMember();
    const group = this.group();
    if (!member || !group)
      return 'Remove member?';
    return `Remove ${member.displayName} from ${group.name}?`;
  }

  /** List the group permissions to consider before confirming a removal. */
  private removalGrants(): GroupRow['access']['grants']
  {
    return this.group()?.access.grants ?? [];
  }

  /** Prepare one command for a local membership the person may review. */
  openReview(member: Member): boolean
  {
    const group = this.group();
    if (this.changesBlocked() || !group || group.membershipSource !== MembershipSource.local
        || member.membershipSource !== MembershipSource.local)
      return false;
    this.reviewMemberValue.set(member);
    this.draftCommand = { commandId: crypto.randomUUID(), memberId: member.memberId };
    this.reviewOpenValue.set(true);
    return true;
  }

  /** Show member search when a local group can accept another change. */
  openAdd(): void
  {
    const group = this.group();
    if (!group || group.membershipSource !== MembershipSource.local || this.changesBlocked())
      return;
    this.addOpenValue.set(true);
    globalThis.setTimeout(this.focusAddPanel, 0);
  }

  /** Keep the selected member and command ID together for later status checks. */
  addMember(member: MemberDirectory['rows'][number]): void
  {
    const group = this.group();
    if (!group || group.membershipSource !== MembershipSource.local || this.changesBlocked())
      return;
    const displayName = member.displayName || member.email;
    this.pendingChangeValue.set({ action: MembershipAction.Add, commandId: crypto.randomUUID(),
      memberId: member.memberId, displayName });
    this.receiptSeen = false;
    this.changeReferenceValue.set(this.pendingChange()?.commandId);
    this.showAction(ActionState.Applying, addingMessage(displayName, group.name));
    this.detailValue.set('');
    void this.sendChange();
  }

  /** Discard the proposed removal when the review closes. */
  closeReview(): void
  {
    this.reviewOpenValue.set(false);
    this.reviewMemberValue.set(undefined);
    this.draftCommand = undefined;
  }

  /** Submit the reviewed member and command ID only once while a change is pending. */
  async confirmRemoval(): Promise<void>
  {
    const group = this.group();
    const member = this.reviewMember();
    const command = this.draftCommand;
    if (!group || !member || !command || this.pendingChange())
      return;
    this.reviewOpenValue.set(false);
    this.pendingChangeValue.set({ action: MembershipAction.Remove, commandId: command.commandId,
      memberId: member.memberId, displayName: member.displayName });
    this.receiptSeen = false;
    this.changeReferenceValue.set(command.commandId);
    const message = `Sending the removal request for ${member.displayName}…`;
    this.showAction(ActionState.Applying, message);
    this.detailValue.set('');
    await this.sendChange();
  }

  /** Reload the group and dismiss a previous conflict or refusal. */
  async refresh(): Promise<void>
  {
    if (this.actionState() === ActionState.Conflict || this.actionState() === ActionState.Refused) {
      await this.refreshAfterNotice();
      return;
    }
    await this.load();
  }

  /** Retry the member read after a confirmed change without resending the change. */
  async refreshMembers(): Promise<void>
  {
    if (!this.membersUnavailable())
      return;
    await this.readAfterConfirmedChange();
  }

  /** Check the original change without overlapping a submission or another check. */
  async checkStatus(): Promise<void>
  {
    const pendingChange = this.pendingChange();
    if (!pendingChange || this.pollInFlight() || this.postInFlight())
      return;
    const stage = this.receiptSeen ? ActionState.Applying : ActionState.Unconfirmed;
    const message = checkingMessage(pendingChange, this.groupName());
    this.showAction(stage, message);
    await this.followPendingChange();
  }

  /** Resend the pending addition or removal with its original identifier. */
  async resendRemoval(): Promise<void>
  {
    const pendingChange = this.pendingChange();
    if (!pendingChange || this.pollInFlight() || this.postInFlight())
      return;
    const message = resendingMessage(pendingChange, this.groupName());
    this.showAction(ActionState.Applying, message);
    await this.sendChange();
  }

  /** Read the group when no change or other read is in progress. */
  async load(): Promise<void>
  {
    if (this.readInFlight || this.pollInFlight() || this.pendingChange()
        || this.request.signal.aborted)
      return;
    this.readInFlight = true;
    this.stateValue.set(ScreenState.Loading);
    this.statusKindValue.set(PeopleNotice.Checking);
    this.statusMessageValue.set(groupLoading);
    const result = await fetchGroup(this.groupId(), this.request.signal);
    this.readInFlight = false;
    if (this.request.signal.aborted)
      return;
    this.acceptRead(result);
  }

  /** Submit the pending membership change and follow its receipt before showing success. */
  private async sendChange(): Promise<void>
  {
    const pendingChange = this.pendingChange();
    if (!pendingChange || this.request.signal.aborted || this.postInFlight()
        || this.pollInFlight())
      return;
    this.postInFlightValue.set(true);
    const body: MembershipChange = { action: pendingChange.action, commandId: pendingChange.commandId,
      memberId: pendingChange.memberId };
    const result = body.action === MembershipAction.Add
      ? await sendAddMember(this.groupId(), body, this.request.signal)
      : await sendRemoveMember(this.groupId(), body, this.request.signal);
    this.postInFlightValue.set(false);
    if (this.request.signal.aborted)
      return;
    if (result.kind === GroupReply.Ok)
    {
      this.receiptSeen = true;
      const pendingChange = this.pendingChange();
      if (pendingChange) {
        const message = applyingMessage(pendingChange, this.groupName());
        this.showAction(ActionState.Applying, message);
        this.detailValue.set('The server accepted the change. Checking that its records are current.');
      }
      await this.followPendingChange();
      return;
    }
    await this.handleChangeFailure(result);
  }

  /** Check when group and access records both reflect the original command. */
  private async followPendingChange(): Promise<void>
  {
    const pendingChange = this.pendingChange();
    if (!pendingChange || this.request.signal.aborted)
      return;
    this.pollInFlightValue.set(true);
    const result = await followChange(
      this.groupId(), pendingChange.commandId, this.request.signal,
    );
    this.pollInFlightValue.set(false);
    if (this.request.signal.aborted)
      return;
    if (result.kind === GroupReply.AccessChanged)
    {
      this.clearForAccessChange(result.status);
      return;
    }
    if (result.kind === GroupReply.NotFound)
    {
      this.retryAfterNotFoundValue.set(true);
      this.showAction(ActionState.Unconfirmed, noGroupRecord);
      this.detailValue.set('');
      return;
    }
    if (result.kind !== GroupReply.Current)
    {
      if (this.receiptSeen) {
        const message = applyingMessage(pendingChange, this.groupName());
        this.showAction(ActionState.Applying, message);
        this.detailValue.set(ACCEPTED_REMOVAL_DETAIL);
      } else {
        this.showAction(ActionState.Unconfirmed, unconfirmedMessage(pendingChange));
        this.detailValue.set(UNKNOWN_REMOVAL_DETAIL);
      }
      return;
    }
    this.retryAfterNotFoundValue.set(false);
    this.showAction(ActionState.Confirmed, confirmedMessage(pendingChange, this.groupName()));
    const checkedAt = checkTimeLabel(result.checkedAt);
    this.detailValue.set(
      `Group and access records were current when checked at ${checkedAt} UTC.`,
    );
    this.membersUnavailableValue.set(false);
    await this.readAfterConfirmedChange();
  }

  /** Separate refusals from uncertain replies so a pending change can still be checked. */
  private async handleChangeFailure(
    result: GroupFailure,
  ): Promise<void>
  {
    if (result.kind === GroupReply.AccessChanged)
    {
      this.clearForAccessChange(result.status);
      return;
    }
    if (result.kind === GroupReply.Conflict)
    {
      this.clearPendingChange();
      this.actionStateValue.set(ActionState.Conflict);
      this.statusKindValue.set(PeopleNotice.Failed);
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
    this.showAction(ActionState.Unconfirmed, unconfirmedMessage(this.pendingChange()));
    this.detailValue.set(UNKNOWN_REMOVAL_DETAIL);
  }

  /** Check whether the group is still visible before explaining a refusal. */
  private async readForRefusal(): Promise<void>
  {
    const result = await this.readGroupOnce();
    if (this.request.signal.aborted)
      return;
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

  /** Keep the next action and the visible status in step for each membership reply. */
  private showAction(state: ActionState & GroupNotice, message: string): void
  {
    this.actionStateValue.set(state);
    this.statusKindValue.set(state);
    this.statusMessageValue.set(message);
  }

  /** Explain which membership change the server declined. */
  private showRefusedRemoval(detail: string): void
  {
    this.showAction(ActionState.Refused, refusedMessage(this.pendingChange()));
    this.detailValue.set(detail);
  }

  /** Clear the previous notice and show the latest group before another change. */
  private async refreshAfterNotice(): Promise<void>
  {
    const result = await this.readGroupOnce();
    if (this.request.signal.aborted)
      return;
    this.clearPendingChange();
    this.actionStateValue.set(ActionState.Idle);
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
  private async readAfterConfirmedChange(): Promise<void>
  {
    const result = await this.readGroupOnce();
    if (this.request.signal.aborted)
      return;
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
  private async readGroupOnce(): Promise<Outcome<GroupRow | undefined>>
  {
    if (this.readInFlight)
      return { kind: GroupReply.Unavailable };
    this.readInFlight = true;
    const result = await fetchGroup(this.groupId(), this.request.signal);
    this.readInFlight = false;
    return result;
  }

  /** Distinguish a missing group from a failed read or a loss of access. */
  private acceptRead(result: Outcome<GroupRow | undefined>): void
  {
    if (result.kind === GroupReply.Ok)
    {
      if (!result.value) {
        this.groupValue.set(undefined);
        this.stateValue.set(ScreenState.Missing);
        this.statusKindValue.set(PeopleNotice.Removed);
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
    this.stateValue.set(ScreenState.Failed);
    this.statusKindValue.set(PeopleNotice.Failed);
    this.statusMessageValue.set(groupsUnavailable);
    this.detailValue.set('Nothing changed. Reading again is safe.');
  }

  /** Show the latest group or clear the details if it is missing. */
  private acceptGroup(group: GroupRow | undefined): void
  {
    if (!group) {
      this.groupValue.set(undefined);
      this.stateValue.set(ScreenState.Missing);
      return;
    }
    this.groupValue.set(group);
    this.stateValue.set(ScreenState.Ready);
  }

  /** Discard the command and selected member together to prevent a stale retry. */
  private clearPendingChange(): void
  {
    this.pendingChangeValue.set(undefined);
    this.receiptSeen = false;
    this.reviewMemberValue.set(undefined);
    this.draftCommand = undefined;
  }

  /** Give change messages a fallback while the group name is unavailable. */
  private groupName(): string
  {
    return this.group()?.name ?? groupWithoutName;
  }

  /** Prevent overlapping changes until the previous result has been resolved. */
  private isChangeBlocked(): boolean
  {
    return !!this.pendingChange() || this.actionState() === ActionState.Conflict
      || this.actionState() === ActionState.Refused;
  }

  /** Stop outstanding reads and remove private details after access is lost. */
  clearForAccessChange(status?: number): void
  {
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
    this.stateValue.set(ScreenState.Access);
    this.actionStateValue.set(ActionState.Idle);
    this.statusKindValue.set(PeopleNotice.AccessChanged);
    this.statusMessageValue.set(accessChangedMessage);
    this.detailValue.set(accessChangedDetail(status));
  }

  /** Wait for the updated page to appear before moving focus. */
  private focusHeadingSoon(): void
  {
    if (this.focusTimer !== undefined)
      globalThis.clearTimeout(this.focusTimer);
    this.focusTimer = globalThis.setTimeout(this.focusHeading, 0);
  }
}
