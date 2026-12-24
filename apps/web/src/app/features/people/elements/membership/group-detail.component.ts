/** @file Present the people, shared assistants and access granted by one group. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { GroupRow } from '@opencrane/protocol';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { DogEar } from '../../../../elements/paper';
import { compareByDisplayName, grantCountLabel, grantResourceLabel, memberCountLabel,
  sharedAssistantIds, sourceLabel, useGrants } from '../../../../../../state/people/group-wording';

/** Ask the parent to review a removal and remember where to return focus. */
export type RemoveRequested = {
  /** Identify the membership the administrator selected. */
  member: GroupRow['members'][number];
  /** Return focus to this button after closing the review. */
  opener: HTMLButtonElement;
};

/** Display the checked group and request changes through the parent screen. */
@Component({ selector: 'oc-group-detail', imports: [SharedStateComponent, DogEar],
  templateUrl: './group-detail.component.html', styleUrl: './group-detail.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush })
export class GroupDetailComponent {
  /** Show details returned by the last successful group read. */
  readonly group = input.required<GroupRow>();
  /** Offer changes only when the parent reports management permission. */
  readonly canManage = input(false);
  protected readonly grantResourceLabel = grantResourceLabel;
  /** Mark the person whose change has yet to be confirmed. */
  readonly pendingMemberId = input<string | undefined>(undefined);
  /** Explain whether this person is joining or leaving the group. */
  readonly pendingAction = input<'add' | 'remove' | undefined>(undefined);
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
  protected requestRemove(member: GroupRow['members'][number], event: MouseEvent): void {
    const target = event.currentTarget;
    if (!(target instanceof HTMLButtonElement)) return;
    this.removeRequested.emit({ member, opener: target });
  }
  /** Show names alphabetically without rearranging the supplied membership list. */
  protected sortedMembers(): GroupRow['members'] {
    return [...this.group().members].sort(compareByDisplayName);
  }
}
