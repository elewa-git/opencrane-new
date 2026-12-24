/** @file Keep role changes and departure reviews separate during one member visit. */

import { bothProjectionsCurrent } from '../../projections';
import { computed, signal, type Signal } from '@angular/core';
import type { MemberRemovalReceipt } from '@opencrane/protocol-people-members/types';
import type { ScreenState } from '../people.types';
import { fetchDeparture, fetchMember, fetchMemberAccess, fetchRemovalStatus,
  fetchMemberRoleStatus, sendMemberRemoval, sendMemberRole } from './members-api';
import {
  MemberConflict, MemberResult, type Access, type AccessState, type Departure,
  type AssignableRole, type DepartureState, type Detail, type Header,
  type MemberReply, type RoleStatus,
} from './members.types';

/** Read a person's details and coordinate one change at a time. */
export class MemberDetailStore
{
  private readonly memberId: Signal<string>;
  private readonly focusAccessHeading: () => void;
  private readonly memberValue = signal<Header | Detail | undefined>(undefined);
  private readonly detailValue = signal<Detail | undefined>(undefined);
  private readonly accessValue = signal<Access | undefined>(undefined);
  private readonly stateValue = signal<ScreenState>('loading');
  private readonly accessStateValue = signal<AccessState>('idle');
  private readonly memberLoadedAtValue = signal<string | undefined>(undefined);
  private readonly accessLoadedAtValue = signal<string | undefined>(undefined);
  private readonly denialStatusValue = signal<number | undefined>(undefined);
  private readonly drawerOpenValue = signal(false);
  private readonly departureValue = signal<Departure | undefined>(undefined);
  private readonly departureStateValue = signal<DepartureState>('loading');
  private readonly removalStateValue = signal<'idle' | 'sending' | 'unknown' | 'removed'>('idle');
  private readonly removalNoticeValue = signal('');
  private readonly removalReceiptValue = signal<MemberRemovalReceipt | undefined>(undefined);
  private readonly checkingStatusValue = signal(false);
  private readonly lostAfterRemovalValue = signal(false);
  private readonly roleOpenValue = signal(false);
  private readonly chosenRoleValue = signal<AssignableRole>('member');
  private readonly roleStateValue = signal<'idle' | 'sending' | 'unknown' | 'applying'
    | 'confirmed' | 'unchanged'>('idle');
  private readonly roleNoticeValue = signal('');
  private readonly roleCheckingValue = signal(false);
  private readonly commandId = signal<string | undefined>(undefined);
  private readonly roleCommandId = signal<string | undefined>(undefined);

  /** Show the available member details, including a restricted header. */
  readonly member = this.memberValue.asReadonly();
  /** Expose full details only after a permitted read. */
  readonly detail = this.detailValue.asReadonly();
  /** List the grants returned by the separate access check. */
  readonly access = this.accessValue.asReadonly();
  /** Decide whether the person can still be shown. */
  readonly state = this.stateValue.asReadonly();
  /** Allow a failed grant check to be retried independently. */
  readonly accessState = this.accessStateValue.asReadonly();
  /** Show when the member details were last read. */
  readonly memberLoadedAt = this.memberLoadedAtValue.asReadonly();
  /** Show when the access list was last read. */
  readonly accessLoadedAt = this.accessLoadedAtValue.asReadonly();
  /** Distinguish a lost session from denied access. */
  readonly denialStatus = this.denialStatusValue.asReadonly();
  /** Show the departure review for this member. */
  readonly drawerOpen = this.drawerOpenValue.asReadonly();
  /** Describe the consequences checked for this removal. */
  readonly departure = this.departureValue.asReadonly();
  /** Tell the drawer whether the review is ready. */
  readonly departureState = this.departureStateValue.asReadonly();
  /** Indicate whether a removal may be submitted or needs a check. */
  readonly removalState = this.removalStateValue.asReadonly();
  /** Explain the result of the departure request. */
  readonly removalNotice = this.removalNoticeValue.asReadonly();
  /** Keep the confirmed removal available after the member disappears. */
  readonly removalReceipt = this.removalReceiptValue.asReadonly();
  /** Avoid overlapping checks of the same removal. */
  readonly checkingStatus = this.checkingStatusValue.asReadonly();
  /** Explain loss of access after the command was submitted. */
  readonly lostAfterRemoval = this.lostAfterRemovalValue.asReadonly();
  /** Show the role review for this person. */
  readonly roleOpen = this.roleOpenValue.asReadonly();
  /** Show the proposed role separately from the saved role. */
  readonly chosenRole = this.chosenRoleValue.asReadonly();
  /** Track the role request through submission and confirmation. */
  readonly roleState = this.roleStateValue.asReadonly();
  /** Explain which role change was saved or refused. */
  readonly roleNotice = this.roleNoticeValue.asReadonly();
  /** Disable duplicate checks for the same role command. */
  readonly roleChecking = this.roleCheckingValue.asReadonly();
  /** Label the person using the details the viewer may see. */
  readonly name = computed(this.memberName.bind(this));
  /** Allow a departure review only when the current details permit it. */
  readonly canRemove = computed(this.removalAllowed.bind(this));
  /** Block a competing removal until the role request is resolved. */
  readonly rolePending = computed(this.hasRoleCommand.bind(this));
  /** Block a competing role change until the removal is resolved. */
  readonly removalPending = computed(this.hasRemovalCommand.bind(this));

  private readonly request = new AbortController();
  private generation = 0;
  private drawerGeneration = 0;
  private roleGeneration = 0;
  private focusTimer: number | undefined;

  /** Keep each visit tied to the current member and the screen that can move focus. */
  constructor(memberId: Signal<string>, focusAccessHeading: () => void)
  {
    this.memberId = memberId;
    this.focusAccessHeading = focusAccessHeading;
  }

  /** Block removal until the role command has a definite outcome. */
  private hasRoleCommand(): boolean
  {
    return !!this.roleCommandId();
  }

  /** Block role changes while the screen is tracking a removal. */
  private hasRemovalCommand(): boolean
  {
    return !!this.commandId();
  }

  /** Cancel outstanding requests and scheduled focus changes when leaving the page. */
  close(): void
  {
    this.generation += 1;
    this.roleGeneration += 1;
    this.request.abort();
    if (this.focusTimer !== undefined)
      clearTimeout(this.focusTimer);
  }

  /** Use a neutral label until a display name is available. */
  private memberName(): string
  {
    return this.member()?.displayName || 'Member';
  }

  /** Review a permitted role change only when no other member change is pending. */
  openRole(): boolean
  {
    const detail = this.detail();
    if (!detail?.permissions.changeRole || detail.role === 'owner'
      || this.roleCommandId() || this.commandId() || this.state() !== 'ready')
      return false;
    this.roleStateValue.set('idle');
    this.chosenRoleValue.set(detail.role === 'admin' ? 'admin' : 'member');
    this.roleNoticeValue.set('');
    this.roleOpenValue.set(true);
    return true;
  }

  /** Preserve an uncertain result when closing the dialog during submission. */
  closeRole(): void
  {
    if (!this.roleOpen())
      return;
    this.roleGeneration += 1;
    this.roleOpenValue.set(false);
    if (this.roleState() === 'sending')
    {
      this.roleStateValue.set('unknown');
      this.roleNoticeValue.set("We couldn't tell whether the role change was saved.");
    }
  }

  /** Accept only Member or Admin from the role controls. */
  selectRole(value: string): void
  {
    if (value === 'member' || value === 'admin')
      this.chosenRoleValue.set(value);
  }

  /** Send the chosen role against the membership version the person reviewed. */
  async changeRole(): Promise<void>
  {
    const detail = this.detail();
    if (!detail || !this.canSubmitRole(detail))
      return;
    const generation = ++this.roleGeneration;
    const commandId = crypto.randomUUID();
    this.roleCommandId.set(commandId);
    this.roleStateValue.set('sending');
    const body = { commandId, expectedSequence: detail.memberSequence,
      newRole: this.chosenRole() };
    const result = await sendMemberRole(this.memberId(), body, this.request.signal);
    if (this.clearOnDenial(result))
      return;
    if (generation !== this.roleGeneration || this.state() === 'access')
      return;
    if (result.kind === MemberResult.Ok)
    {
      this.closeRole();
      this.roleStateValue.set('applying');
      this.roleNoticeValue.set('Role change saved. Access is still updating.');
      void this.checkRoleStatus();
      return;
    }
    if (result.kind === MemberResult.Conflict || result.kind === MemberResult.Invalid)
    {
      this.roleCommandId.set(undefined);
      this.roleStateValue.set('idle');
      this.closeRole();
      if (result.kind === MemberResult.Conflict && result.reason === MemberConflict.Owner)
      {
        this.roleNoticeValue.set('This person is an Owner. Manage owners on the Owners page.');
      }
      else if (result.kind === MemberResult.Conflict)
      {
        this.roleNoticeValue.set('Nothing was saved. Review the latest member role.');
        void this.refresh();
      }
      else
      {
        this.roleNoticeValue.set('The role change was not sent. Review it again.');
      }
      return;
    }
    this.roleStateValue.set('unknown');
    this.roleNoticeValue.set("We couldn't tell whether the role change was saved.");
  }

  /** Prevent unchanged, unauthorised or overlapping role submissions. */
  private canSubmitRole(detail: Detail): boolean
  {
    return this.roleOpen() && this.roleState() === 'idle'
      && this.chosenRole() !== detail.role && detail.permissions.changeRole
      && !this.commandId();
  }

  /** Read the original role command without submitting the change again. */
  async checkRoleStatus(): Promise<void>
  {
    const commandId = this.roleCommandId();
    if (!commandId || this.roleChecking())
      return;
    const generation = this.roleGeneration;
    this.roleCheckingValue.set(true);
    const result = await fetchMemberRoleStatus(this.memberId(), commandId, this.request.signal);
    this.roleCheckingValue.set(false);
    if (this.clearOnDenial(result))
      return;
    if (generation !== this.roleGeneration || this.state() === 'access')
      return;
    if (result.kind === MemberResult.Ok)
    {
      this.showRoleStatus(result.value);
      return;
    }
    this.roleStateValue.set('unknown');
    if (result.kind === MemberResult.Missing)
    {
      this.roleNoticeValue.set('No result recorded yet. The original request may still arrive.');
    }
    else
    {
      this.roleNoticeValue.set("We couldn't tell whether the role change was saved.");
    }
  }

  /** Check both the recorded role and updated permissions before confirming success. */
  private showRoleStatus(status: RoleStatus): void
  {
    if (this.roleOpen())
      this.closeRole();
    if (status.effect === 'none_target_became_owner')
    {
      this.roleStateValue.set('unchanged');
      this.roleNoticeValue.set('The role was not changed. This person became an Owner.');
      this.roleCommandId.set(undefined);
      void this.refresh();
      return;
    }
    if (!bothProjectionsCurrent(status.projection))
    {
      this.roleStateValue.set('applying');
      this.roleNoticeValue.set('Role change saved. Access is still updating.');
      return;
    }
    this.roleStateValue.set('confirmed');
    const role = status.newRole === 'admin' ? 'Admin' : 'Member';
    const article = role === 'Admin' ? 'an' : 'a';
    this.roleNoticeValue.set(`${this.name()} is now ${article} ${role}`);
    this.roleCommandId.set(undefined);
    void this.refresh();
  }

  /** Review a possible departure or resume checking an earlier removal. */
  openDeparture(): boolean
  {
    if (!this.detail() || this.member()?.role === 'owner' || this.state() !== 'ready'
      || this.roleCommandId())
      return false;
    this.drawerOpenValue.set(true);
    if (!this.commandId())
    {
      this.removalStateValue.set('idle');
      this.removalNoticeValue.set('');
      void this.readDeparture();
    }
    return true;
  }

  /** Retain the reviewed facts while a removal still needs confirmation. */
  closeDeparture(): void
  {
    this.drawerGeneration += 1;
    this.drawerOpenValue.set(false);
    // Keep the reviewed computer facts while a removal command can still be confirmed.
    if (!this.commandId())
      this.departureValue.set(undefined);
    if (!this.commandId())
      this.removalStateValue.set('idle');
    if (this.commandId() && this.removalState() === 'sending')
    {
      this.removalStateValue.set('unknown');
      this.removalNoticeValue.set('The result is unknown. Check status before taking another action.');
    }
  }

  /** Load the impact of removal only for the review that is still open. */
  async readDeparture(): Promise<void>
  {
    if (!this.drawerOpen() || this.commandId())
      return;
    const generation = ++this.drawerGeneration;
    this.departureValue.set(undefined);
    this.departureStateValue.set('loading');
    const result = await fetchDeparture(this.memberId(), this.request.signal);
    if (this.clearOnDenial(result))
      return;
    if (generation !== this.drawerGeneration || !this.drawerOpen())
      return;
    if (result.kind !== MemberResult.Ok)
    {
      this.departureStateValue.set('failed');
      return;
    }
    this.departureValue.set(result.value);
    this.departureStateValue.set('ready');
  }

  /** Require permission, a complete review and no unresolved shared work or role change. */
  private removalAllowed(): boolean
  {
    const review = this.departure();
    return this.drawerOpen() && this.removalState() === 'idle'
      && this.departureState() === 'ready' && !!review?.complete
      && review.permissions.remove && review.ownedSharedWork.length === 0
      && !this.roleCommandId();
  }

  /** Bind removal to the reviewed version and request a fresh review on conflict. */
  async removeMember(): Promise<void>
  {
    const review = this.departure();
    if (!this.canRemove() || !review)
      return;
    const generation = this.drawerGeneration;
    const commandId = crypto.randomUUID();
    this.commandId.set(commandId);
    this.removalStateValue.set('sending');
    const body = { commandId, expectedSequence: review.memberSequence,
      reviewRevision: review.reviewRevision };
    const result = await sendMemberRemoval(this.memberId(), body, this.request.signal);
    if (this.clearOnDenial(result))
      return;
    if (generation !== this.drawerGeneration || !this.drawerOpen())
      return;
    if (result.kind === MemberResult.Ok)
    {
      this.showRemovalReceipt(result.value);
      if (!result.value.projection)
        void this.checkRemovalStatus();
      return;
    }
    if (result.kind === MemberResult.Conflict)
    {
      this.commandId.set(undefined);
      this.removalStateValue.set('idle');
      if (result.reason === MemberConflict.Owner)
      {
        this.removalNoticeValue.set('Owners step down first.');
      }
      else
      {
        this.removalNoticeValue.set('The review changed. Check it again before removing.');
      }
      await this.readDeparture();
      return;
    }
    this.removalStateValue.set('unknown');
    this.removalNoticeValue.set('The result is unknown. Check status before taking another action.');
  }

  /** Check progress for the same command and preserve any confirmed removal. */
  async checkRemovalStatus(): Promise<void>
  {
    const commandId = this.commandId();
    if (!commandId || this.checkingStatus())
      return;
    const generation = this.drawerGeneration;
    this.checkingStatusValue.set(true);
    const result = await fetchRemovalStatus(this.memberId(), commandId, this.request.signal);
    this.checkingStatusValue.set(false);
    if (this.clearOnDenial(result))
      return;
    if (this.removalState() !== 'removed'
      && (generation !== this.drawerGeneration || !this.drawerOpen()))
      return;
    if (result.kind === MemberResult.Ok)
    {
      this.showRemovalReceipt(result.value);
      return;
    }
    if (this.removalReceipt())
    {
      this.removalNoticeValue.set('Access ended. Progress is not available yet.');
      return;
    }
    this.removalStateValue.set('unknown');
    if (result.kind === MemberResult.Missing)
    {
      this.removalNoticeValue.set('No result recorded yet; the original request may still arrive.');
    }
    else
    {
      this.removalNoticeValue.set('Status is unavailable. Check again later.');
    }
  }

  /** Stop older member reads from overwriting the saved removal. */
  private showRemovalReceipt(receipt: MemberRemovalReceipt): void
  {
    this.generation += 1;
    this.removalReceiptValue.set(receipt);
    this.removalStateValue.set('removed');
    this.removalNoticeValue.set('Access ended when the removal was saved.');
    this.closeDeparture();
  }

  /** Read access only when the latest member reply includes full details. */
  async refresh(): Promise<void>
  {
    if (this.state() === 'access' || this.removalState() === 'removed'
      || this.request.signal.aborted)
      return;
    const generation = ++this.generation;
    this.stateValue.set('loading');
    const result = await fetchMember(this.memberId(), this.request.signal);
    if (this.request.signal.aborted)
      return;
    if (this.clearOnDenial(result))
      return;
    if (generation !== this.generation)
      return;
    if (result.kind === MemberResult.Missing)
    {
      this.clearForMissingMember();
      return;
    }
    if (result.kind !== MemberResult.Ok)
    {
      this.stateValue.set('failed');
      return;
    }
    this.memberValue.set(result.value);
    if (!('email' in result.value))
    {
      this.detailValue.set(undefined);
      this.accessValue.set(undefined);
      this.accessStateValue.set('idle');
      this.memberLoadedAtValue.set(new Date().toISOString());
      this.accessLoadedAtValue.set(undefined);
      this.stateValue.set('ready');
      return;
    }
    this.detailValue.set(result.value);
    this.memberLoadedAtValue.set(new Date().toISOString());
    this.stateValue.set('ready');
    if (!this.roleCommandId() && (this.roleState() === 'confirmed'
      || this.roleState() === 'unchanged'))
      this.roleStateValue.set('idle');
    this.accessStateValue.set('loading');
    await this.readAccess(generation);
  }

  /** Record a separate access check time and honour any live refusal. */
  private async readAccess(generation: number): Promise<void>
  {
    const result = await fetchMemberAccess(this.memberId(), this.request.signal);
    if (this.request.signal.aborted)
      return;
    // A refusal from any live read withdraws old detail, even if a newer read succeeded.
    if (this.clearOnDenial(result))
      return;
    if (generation !== this.generation)
      return;
    if (result.kind === MemberResult.Missing)
    {
      this.clearForMissingMember();
      return;
    }
    if (result.kind !== MemberResult.Ok)
    {
      this.accessStateValue.set('failed');
      return;
    }
    this.accessValue.set(result.value);
    this.accessLoadedAtValue.set(new Date().toISOString());
    this.accessStateValue.set('ready');
  }

  /** Clear both sets of details and drafts when the member can no longer be found. */
  private clearForMissingMember(): void
  {
    this.generation += 1;
    this.request.abort();
    this.memberValue.set(undefined);
    this.detailValue.set(undefined);
    this.accessValue.set(undefined);
    this.clearDeparture();
    this.clearRole();
    this.memberLoadedAtValue.set(undefined);
    this.accessLoadedAtValue.set(undefined);
    this.accessStateValue.set('idle');
    this.stateValue.set('missing');
  }

  /** Withdraw access even if an earlier request fails after a newer one succeeds. */
  private clearOnDenial(result: MemberReply): boolean
  {
    if (result.kind !== MemberResult.Denied)
      return false;
    this.clearForAccessLoss(result.status);
    return true;
  }

  /** Hide private details and focus the notice explaining why access ended. */
  private clearForAccessLoss(status: number): void
  {
    this.generation += 1;
    this.request.abort();
    this.memberValue.set(undefined);
    this.detailValue.set(undefined);
    this.accessValue.set(undefined);
    this.lostAfterRemovalValue.set(!!this.commandId());
    this.clearDeparture();
    this.clearRole();
    this.memberLoadedAtValue.set(undefined);
    this.accessLoadedAtValue.set(undefined);
    this.denialStatusValue.set(status);
    this.accessStateValue.set('idle');
    this.stateValue.set('access');
    this.focusTimer = globalThis.setTimeout(this.focusAccessHeading, 0);
  }

  /** Discard review details and ignore replies for the abandoned removal. */
  private clearDeparture(): void
  {
    this.drawerGeneration += 1;
    this.drawerOpenValue.set(false);
    this.departureValue.set(undefined);
    this.removalReceiptValue.set(undefined);
    this.commandId.set(undefined);
    this.removalNoticeValue.set('');
  }

  /** Forget the role command and invalidate replies for the old dialog. */
  private clearRole(): void
  {
    this.roleGeneration += 1;
    this.roleOpenValue.set(false);
    this.roleCommandId.set(undefined);
    this.roleNoticeValue.set('');
  }
}
