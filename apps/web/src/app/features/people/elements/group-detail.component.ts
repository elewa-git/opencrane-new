import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { GroupRow } from '@opencrane/protocol';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { DogEar } from '../../../elements/paper';
import { compareByDisplayName, grantCountLabel, grantResourceLabel, memberCountLabel,
  sharedAssistantIds, sourceLabel, useGrants } from '../../../../../state/people/group-wording';

export type RemoveRequested = {
  member: GroupRow['members'][number];
  opener: HTMLButtonElement;
};

@Component({ selector: 'oc-group-detail', imports: [SharedStateComponent, DogEar],
  templateUrl: './group-detail.component.html', styleUrls: ['./people.css'],
  changeDetection: ChangeDetectionStrategy.OnPush })
export class GroupDetailComponent {
  readonly group = input.required<GroupRow>();
  readonly canManage = input(false);
  protected readonly grantResourceLabel = grantResourceLabel;
  readonly pendingMemberId = input<string | undefined>(undefined);
  readonly pendingAction = input<'add' | 'remove' | undefined>(undefined);
  readonly changesBlocked = input(false);
  readonly membersUnavailable = input(false);
  readonly removeRequested = output<RemoveRequested>();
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
