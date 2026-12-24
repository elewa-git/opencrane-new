/** @file Guide a directory visit from member search to groups and invitations. */

import {
  ChangeDetectionStrategy, Component, input, type OnDestroy, type OnInit,
  viewChild,
} from '@angular/core';
import { nextTabIndex } from '../../../elements/tabs/next-tab';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { PeopleStore } from '../../../../../state/people/people.store';
import { LoadState } from '../../../../../state/connection/reads/read-state.types';
import {
  accessChangedMessage, groupsUnavailable, loadingGroups, PeopleNotice, Tab,
} from '../../../../../state/people/people.types';
import { checkTimeLabel } from '../../../../../state/presentation';
import { GroupsListComponent } from '../elements/group-list/groups-list.component';
import { MembersListComponent } from '../elements/member-list/members-list.component';
import { InvitePanelComponent } from '../elements/invite/invite-panel.component';

const submitKey = 'Enter';

/** Connect the selected tab and open drawers to the directory store. */
@Component({
  selector: 'oc-people-screen',
  imports: [
    SharedStateComponent, OverlayPanelComponent, GroupsListComponent, MembersListComponent,
    GrainLoaderComponent, InvitePanelComponent,
  ],
  templateUrl: './people-screen.component.html', styleUrl: './people-screen.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeopleScreenComponent implements OnInit, OnDestroy
{
  /** Show the organisation whose directory the visitor is browsing. */
  readonly organisationName = input.required<string>();
  protected readonly invitePanel = viewChild(InvitePanelComponent);
  protected readonly people = new PeopleStore(
    globalThis.location.search, this.clearInvitation.bind(this),
  );
  protected readonly LoadState = LoadState;
  protected readonly PeopleNotice = PeopleNotice;
  protected readonly accessChangedMessage = accessChangedMessage;
  protected readonly groupsUnavailable = groupsUnavailable;
  protected readonly loadingGroups = loadingGroups;
  protected readonly directoryTabs = Tab;
  protected readonly tabs: readonly { id: Tab; label: string }[] = [
    { id: Tab.Members, label: 'Members' },
    { id: Tab.Groups, label: 'Groups' },
    { id: Tab.Invitations, label: 'Invitations' },
  ];

  /** Load the selected tab when the directory opens. */
  ngOnInit(): void
  {
    this.people.start();
  }

  /** Cancel outstanding reads and commands for this visit. */
  ngOnDestroy(): void
  {
    this.people.close();
  }

  /** Remove the invitation before the rest of the directory is hidden. */
  private clearInvitation(): void
  {
    const panel = this.invitePanel();
    panel?.clearAccess();
  }

  /** Pass the opening button to the invitation drawer so focus can return. */
  protected openInvite(button: HTMLButtonElement): void
  {
    const panel = this.invitePanel();
    panel?.open(button);
  }

  /** Forward the proposed name so the store can check for duplicates. */
  protected nameChanged(event: Event): void
  {
    this.people.nameChanged(inputValue(event));
  }

  /** Forward a filter without making the store depend on a browser event. */
  protected setQuery(event: Event): void
  {
    this.people.setQuery(inputValue(event));
  }

  /** Handle Enter as a request to create the group without submitting the form twice. */
  protected createFromEnter(event: Event): Promise<void> | undefined
  {
    if (!(event instanceof KeyboardEvent) || event.key !== submitKey)
      return undefined;
    event.preventDefault();
    return this.people.create();
  }

  /** Show the time of the last successful group read in UTC. */
  protected loadedTime(): string
  {
    const value = this.people.loadedAt();
    if (!value)
      return '';
    return `${checkTimeLabel(value)} UTC`;
  }

  /** Show all groups again and return focus to the search field. */
  protected clearSearch(field: HTMLInputElement): void
  {
    this.people.setQuery('');
    field.focus();
  }

  /** Move both selection and keyboard focus when navigating the directory tabs. */
  protected tabKeydown(event: KeyboardEvent): void
  {
    let current = 0;
    for (let index = 0; index < this.tabs.length; index += 1) {
      const tab = this.tabs[index];
      if (tab?.id === this.people.selectedTab())
        current = index;
    }
    const next = nextTabIndex(event.key, current, this.tabs.length);
    if (next < 0)
      return;
    event.preventDefault();
    const tab = this.tabs[next];
    if (!tab)
      return;
    this.people.select(tab.id);
    const button = document.getElementById(`people-tab-${tab.id}`);
    button?.focus();
  }
}

/** Read text only when the event came from an input field. */
function inputValue(event: Event): string
{
  const target = event.target;
  if (!(target instanceof HTMLInputElement))
    return '';
  return target.value;
}
