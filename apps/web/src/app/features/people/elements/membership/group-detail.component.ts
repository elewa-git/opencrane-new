/** @file Present the people, shared assistants and access granted by one group. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { DogEar } from '../../../../elements/appearance/paper';
import { compareByDisplayName, grantCountLabel, grantResourceLabel, memberCountLabel,
  sharedAssistantIds, sourceLabel, useGrants } from '../../../../../../state/people/group-wording';
import {
  MembershipAction, type MembershipChange,
} from '../../../../../../state/people/groups/requests/groups.types';
import { MembershipSource, PeopleNotice } from '../../../../../../state/people/people.types';
import type { RemoveRequested } from './group-detail.types';

/** Display the checked group and request changes through the parent screen. */
@Component({
  selector: 'oc-group-detail',
  imports: [SharedStateComponent, DogEar],
  templateUrl: './group-detail.component.html',
  styleUrl: './group-detail.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GroupDetailComponent
{
  protected readonly notices = PeopleNotice;
  protected readonly sources = MembershipSource;
  protected readonly actions = MembershipAction;
  /** Show details returned by the last successful group read. */
  readonly group = input.required<GroupRow>();
  /** Offer changes only when the parent reports management permission. */
  readonly canManage = input(false);
  protected readonly grantResourceLabel = grantResourceLabel;
  /** Mark the person whose change has yet to be confirmed. */
  readonly pendingMemberId = input<string | undefined>(undefined);
  /** Explain whether this person is joining or leaving the group. */
  readonly pendingAction = input<MembershipChange['action'] | undefined>(undefined);
  /** Disable other changes until the current request is resolved. */
  readonly changesBlocked = input(false);
  /** Withhold the list while membership needs a fresh check. */
  readonly membersUnavailable = input(false);
  /** Send the selected member and return button to the removal review. */
  readonly removeRequested = output<RemoveRequested>();
  /** Ask the parent to read the group again. */
  readonly refreshRequested = output<void>();
  protected readonly grantCountLabel = grantCountLabel;
  protected readonly memberCountLabel = memberCountLabel;
  protected readonly sharedAssistantIds = sharedAssistantIds;
  protected readonly sourceLabel = sourceLabel;
  protected readonly useGrants = useGrants;
  /** Include the button that opened removal review so focus can return to it. */
  protected requestRemove(member: GroupRow['members'][number], event: MouseEvent): void
  {
    const target = event.currentTarget;
    if (!(target instanceof HTMLButtonElement))
      return;
    const request = { member, opener: target };
    this.removeRequested.emit(request);
  }
  /** Show names alphabetically without rearranging the supplied membership list. */
  protected sortedMembers(): GroupRow['members']
  {
    const members = [...this.group().members];
    return members.sort(compareByDisplayName);
  }
}
