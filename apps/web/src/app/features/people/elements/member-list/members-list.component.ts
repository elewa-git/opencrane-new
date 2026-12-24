/** @file Present member search results and paging controls in the directory. */

import {
  ChangeDetectionStrategy, Component, output, type OnDestroy, type OnInit,
} from '@angular/core';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../../elements/status/loaders/grain-loader.component';
import { checkTimeLabel } from '../../../../../../state/people/group-wording';
import { MembersStore } from '../../../../../../state/people/members/search/members.store';
import {
  MemberSearch, type MemberDirectory,
} from '../../../../../../state/people/members/search/member-search.types';
import { noGroupsLabel, PeopleNotice } from '../../../../../../state/people/people.types';

type Member = MemberDirectory['rows'][number];

/** Give each visit to Members a separate search. */
@Component({
  selector: 'oc-members-list',
  imports: [SharedStateComponent, GrainLoaderComponent],
  templateUrl: './members-list.component.html',
  styleUrl: './members-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MembersListComponent implements OnInit, OnDestroy
{
  protected readonly notices = PeopleNotice;
  protected readonly searchStates = MemberSearch;
  /** Tell the directory to clear its rows after a refusal. */
  readonly accessLost = output<number>();
  /** Report whether the latest directory read permits invitations. */
  readonly invitePermission = output<boolean>();
  protected readonly members = new MembersStore(
    this.accessLost.emit.bind(this.accessLost), this.invitePermission.emit.bind(this.invitePermission),
  );

  /** Read the directory when the Members tab opens. */
  ngOnInit(): void
  {
    this.members.start();
  }

  /** Cancel incomplete searches when leaving the tab. */
  ngOnDestroy(): void
  {
    this.members.close();
  }

  /** Pass the current search text to this tab’s store. */
  protected searchChanged(event: Event): void
  {
    const field = event.target;
    if (field instanceof HTMLInputElement)
      this.members.searchChanged(field.value);
  }

  /** Repeat the ordinary input action with an empty query and restore focus. */
  protected clearSearch(field: HTMLInputElement): void
  {
    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
  }

  /** Show when the directory was last read successfully in UTC. */
  protected loadedTime(): string
  {
    const value = this.members.loadedAt();
    if (!value)
      return '';
    return `${checkTimeLabel(value)} UTC`;
  }

  /** Use the email address when a member has no display name. */
  protected memberName(member: Member): string
  {
    return member.displayName || member.email;
  }

  /** Show group membership alongside each person, including an empty list. */
  protected groupNames(member: Member): string
  {
    if (member.groups.length === 0)
      return noGroupsLabel;
    const names = member.groups.map(groupName);
    return names.join(', ');
  }
}

/** Use each group’s display name in the member summary. */
function groupName(group: Member['groups'][number]): string
{
  return group.name;
}
