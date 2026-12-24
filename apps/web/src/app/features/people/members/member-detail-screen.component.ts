/** @file Show a member's details and guide role and departure reviews. */

import {
  ChangeDetectionStrategy, Component, ElementRef, input, viewChild,
  type OnDestroy, type OnInit,
} from '@angular/core';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { HingeDrawerComponent } from '../../../elements/dialogs/hinge-drawer.component';
import { ModalSheetComponent } from '../../../elements/dialogs/modal-sheet.component';
import { DialogFocusStore } from '../../../../../state/people/dialogs/dialog-focus.store';
import { checkTimeLabel } from '../../../../../state/people/group-wording';
import type {
  Departure, Detail, MemberAccessSource, MemberGrantStatus,
} from '../../../../../state/people/members/members.types';
import { MemberDetailStore } from '../../../../../state/people/members/member-detail.store';

/** Send each review to the current member store and restore focus on close. */
@Component({
  selector: 'oc-member-detail-screen',
  imports: [GrainLoaderComponent, HingeDrawerComponent, ModalSheetComponent],
  templateUrl: './member-detail-screen.component.html',
  styleUrl: './member-detail-screen.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberDetailScreenComponent implements OnInit, OnDestroy
{
  /** Read the member selected by the page address. */
  readonly memberId = input.required<string>();
  /** Name the organisation the member would leave. */
  readonly organisationName = input('the organisation');
  private readonly accessHeading = viewChild<ElementRef<HTMLElement>>('accessHeading');
  protected readonly details = new MemberDetailStore(
    this.memberId, this.focusAccessHeading.bind(this),
  );
  protected readonly roleFocus = new DialogFocusStore();
  protected readonly departureFocus = new DialogFocusStore();
  protected readonly checkLabel = checkLabel;
  protected readonly sectionLabel = sectionLabel;
  protected readonly sourceLabel = sourceLabel;
  protected readonly historyStatusLabel = historyStatusLabel;
  protected readonly groupSource = groupSource;

  /** Read the selected person’s details when the page opens. */
  ngOnInit(): void
  {
    void this.details.refresh();
  }

  /** End the requests and focus work for this visit. */
  ngOnDestroy(): void
  {
    this.roleFocus.clear();
    this.departureFocus.clear();
    this.details.close();
  }

  /** Remember the button to focus again if the role review opens. */
  protected openRole(opener: HTMLButtonElement): void
  {
    const opened = this.details.openRole();
    this.roleFocus.rememberIfOpened(opener, opened);
  }

  /** Remember the button to focus again if the departure review opens. */
  protected openDeparture(opener: HTMLButtonElement): void
  {
    const opened = this.details.openDeparture();
    this.departureFocus.rememberIfOpened(opener, opened);
  }

  /** Pass the selected radio value to the current role review. */
  protected selectRole(event: Event): void
  {
    const input = event.target;
    if (input instanceof HTMLInputElement)
      this.details.selectRole(input.value);
  }

  /** Move focus to the notice once the screen has removed protected details. */
  private focusAccessHeading(): void
  {
    const heading = this.accessHeading();
    heading?.nativeElement.focus();
  }

  /** Name the person and the new role on the confirmation button. */
  protected roleConfirmLabel(): string
  {
    const role = this.details.chosenRole() === 'admin' ? 'Admin' : 'Member';
    const article = role === 'Admin' ? 'an' : 'a';
    return `Make ${this.details.name()} ${article} ${role}`;
  }

  /** Show the date the person joined, using UTC to avoid a local date shift. */
  protected joinedDate(): string
  {
    const joinedAt = this.details.detail()?.joinedAt;
    if (!joinedAt)
      return '';
    const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric',
      timeZone: 'UTC' };
    const joined = new Date(joinedAt);
    return joined.toLocaleDateString('en-GB', options);
  }

  /** Show a separate UTC check time for member details and access. */
  protected loadedTime(loadedAt: string | undefined): string
  {
    return loadedAt ? `${checkTimeLabel(loadedAt)} UTC` : '';
  }

  /** Use the access list to name an assistant when a label is available. */
  protected assistantName(assistantId: string): string
  {
    const rows = this.details.access()?.rows ?? [];
    for (const row of rows) {
      if (row.resourceType === 'assistant' && row.resourceId === assistantId) {
        return row.label || row.resourceId;
      }
    }
    return assistantId;
  }

  /** Show exactly when the server recorded removal in UTC. */
  protected removedTime(): string
  {
    const time = this.details.removalReceipt()?.removedAt;
    if (!time)
      return '';
    const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short',
      year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' };
    const removed = new Date(time);
    return `${removed.toLocaleString('en-GB', options)} UTC`;
  }

  /** Describe how far access or content records have caught up with the removal. */
  protected progressLabel(part: 'iam' | 'content'): string
  {
    const state = this.details.removalReceipt()?.projection?.[part];
    const label = part === 'iam' ? 'IAM' : 'Content';
    if (state === 'current')
      return `${label} is current`;
    if (state === 'applying')
      return `${label} is still applying`;
    return `${label} status is not available yet`;
  }
}

/** Distinguish a denied permission from a check that could not be completed. */
function checkLabel(check: MemberGrantStatus): string
{
  if (check === 'allowed')
    return 'Allowed';
  if (check === 'denied')
    return 'Not allowed';
  return "Couldn't check";
}

/** Explain whether the group membership came from the identity provider. */
function groupSource(source: Detail['groups'][number]): string
{
  return source.membershipSource === 'local' ? 'Added here' : 'From identity provider';
}

/** Explain which grant, assistant or group supplied a permission. */
function sourceLabel(source: MemberAccessSource): string
{
  if (source.kind === 'direct')
    return 'Direct grant';
  if (source.kind === 'assistant')
    return 'Assistant grant';
  return `Via ${source.groupName || source.groupId || 'a group'}`;
}

const sectionWords: Record<string, string> = {
  grants: 'Some grants could not be checked',
  group_membership: 'Some group memberships could not be checked',
  unsupported_grants: 'Some older grants could not be checked',
  unsupported_ownership: 'Some assistant owners could not be checked',
  inventory_index: 'The access list is still catching up',
  inventory_limits: 'The access list is too large to check fully',
  retained_content: 'Some saved content is still catching up',
  changed_inventory: 'Access changed during this read',
  permissions: 'Some permission checks were unavailable',
  tool_policy: 'Some tool settings could not be read',
  tool_limits: 'There are more tools than this list can show',
  use_availability: 'Current use could not be checked',
};

/** Identify the part of the access list that could not be checked. */
function sectionLabel(code: string): string
{
  return sectionWords[code] ?? 'Another part of access could not be checked';
}

/** Explain whether earlier routine records can be checked during a departure. */
function historyStatusLabel(status: Departure['routines']['status']): string
{
  if (status === 'absent_on_version')
    return 'None possible on this version';
  if (status === 'unsupported_history')
    return 'Past records cannot be checked';
  return 'Unavailable';
}
