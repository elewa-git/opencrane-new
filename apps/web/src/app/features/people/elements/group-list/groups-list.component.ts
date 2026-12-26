/** @file List groups and their shared assistants in the directory. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { memberCountLabel, sharedAssistantIds, sourceLabel } from '../../../../../../state/people/group-wording';
import { PeopleNotice, MembershipSource } from '../../../../../../state/people/people.types';

/** Render the groups that match the directory filter. */
@Component({
  selector: 'oc-groups-list',
  imports: [SharedStateComponent],
  templateUrl: './groups-list.component.html',
  styleUrl: './groups-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GroupsListComponent
{
  protected readonly notices = PeopleNotice;
  protected readonly sources = MembershipSource;
  /** Display only the groups supplied by the current visit. */
  readonly rows = input.required<GroupRow[]>();
  /** Draw attention to the group just created. */
  readonly highlightedGroupId = input<string>();
  protected readonly memberCountLabel = memberCountLabel;
  protected readonly sourceLabel = sourceLabel;

  /** Show which assistants act for the group, including when there are none. */
  protected assistantLine(group: GroupRow): string
  {
    const assistants = sharedAssistantIds(group.access.grants);
    if (assistants.length === 0)
      return 'No shared assistant';
    return 'Shared assistant: ' + assistants.join(', ');
  }
}
