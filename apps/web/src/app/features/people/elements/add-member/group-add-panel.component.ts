/** @file Let an administrator find a member to add to the open group. */

import {
  ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild,
  type OnDestroy,
} from '@angular/core';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { GroupSearchStore } from '../../../../../../state/people/groups/group-search.store';
import {
  MemberSearch, type MemberDirectory,
} from '../../../../../../state/people/members/search/member-search.types';
import { noGroupsLabel } from '../../../../../../state/people/people.types';

const dismissResultsKey = 'Escape';
type Candidate = MemberDirectory['rows'][number];

/** Show search results and pass one selection to the group screen. */
@Component({
  selector: 'oc-group-add-panel',
  templateUrl: './group-add-panel.component.html',
  styleUrls: ['./group-add-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GroupAddPanelComponent implements OnDestroy
{
  protected readonly searchStates = MemberSearch;
  /** Check current membership before offering to add anyone. */
  readonly group = input.required<GroupRow>();
  /** Keep the panel read-only while a change awaits confirmation. */
  readonly pending = input(false);
  /** Ask the screen to start an addition for this person. */
  readonly addRequested = output<Candidate>();
  /** Tell the screen when a search withdraws access to the group. */
  readonly accessLost = output<number>();
  protected readonly search = new GroupSearchStore(this.accessLost.emit.bind(this.accessLost));
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('searchField');

  /** Let the group page focus search once the panel is open. */
  focus(): void
  {
    this.focusField();
  }

  /** Stop searches when the group no longer needs the panel. */
  ngOnDestroy(): void
  {
    this.search.close();
  }

  /** Keep the field in step with the search text accepted by the store. */
  protected changed(event: Event): void
  {
    const target = event.target;
    if (!(target instanceof HTMLInputElement))
      return;
    this.search.change(target.value);
    target.value = this.search.query();
  }

  /** Hide results while leaving the search text ready to edit. */
  protected escape(event: KeyboardEvent): void
  {
    if (event.key !== dismissResultsKey)
      return;
    this.search.hideResults();
    this.focusField();
  }

  /** Request one addition when this person is absent and no change is pending. */
  protected add(member: Candidate): void
  {
    if (this.pending() || this.alreadyMember(member))
      return;
    this.addRequested.emit(member);
  }

  /** Prevent a second addition of someone already listed in the group. */
  protected alreadyMember(member: Candidate): boolean
  {
    for (const existing of this.group().members) {
      if (existing.memberId === member.memberId)
        return true;
    }
    return false;
  }

  /** Use the email address when the member has no display name. */
  protected name(member: Candidate): string
  {
    return member.displayName || member.email;
  }

  /** Show which other groups this person belongs to before adding them. */
  protected otherGroups(member: Candidate): string
  {
    const names: string[] = [];
    for (const group of member.groups) {
      if (group.groupId !== this.group().groupId)
        names.push(group.name);
    }
    if (!names.length)
      return noGroupsLabel;
    return names.join(', ');
  }

  /** Return focus to the search input when it is visible. */
  private focusField(): void
  {
    const field = this.field();
    field?.nativeElement.focus();
  }
}
