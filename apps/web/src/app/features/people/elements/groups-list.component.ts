import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { GroupRow } from '@opencrane/protocol';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { memberCountLabel, sharedAssistantIds, sourceLabel } from '../../../../../state/people/group-wording';

@Component({ selector: 'oc-groups-list', imports: [SharedStateComponent], templateUrl: './groups-list.component.html',
  styleUrls: ['./people.css'], changeDetection: ChangeDetectionStrategy.OnPush })
export class GroupsListComponent {
  readonly rows = input.required<GroupRow[]>();
  readonly highlightedGroupId = input<string>();
  protected readonly memberCountLabel = memberCountLabel;
  protected readonly sourceLabel = sourceLabel;

  /** Show which assistants act for the group, including when there are none. */
  protected assistantLine(group: GroupRow): string {
    const assistants = sharedAssistantIds(group.access.grants);
    if (assistants.length === 0) return 'No shared assistant';
    return 'Shared assistant: ' + assistants.join(', ');
  }
}
