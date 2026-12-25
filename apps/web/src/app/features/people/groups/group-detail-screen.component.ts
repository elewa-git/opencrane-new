/** @file Connect one group page to its membership reviews and search panel. */

import {
  ChangeDetectionStrategy, Component, ElementRef, input, viewChild,
  type OnDestroy, type OnInit,
} from '@angular/core';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import { DialogFocusStore } from '../../../../../state/people/dialogs/dialog-focus.store';
import { GroupDetailStore } from '../../../../../state/people/groups/group-detail.store';
import { GroupAddPanelComponent } from '../elements/add-member/group-add-panel.component';
import { GroupDetailComponent } from '../elements/membership/group-detail.component';
import type { RemoveRequested } from '../elements/membership/group-detail.types';
import { grantResourceLabel, isSharedAssistant } from '../../../../../state/people/group-wording';
import { ActionState } from '../../../../../state/people/groups/group-detail.types';
import { ScreenState } from '../../../../../state/connection/reads/read-state.types';
import {
  MembershipSource, PeopleNotice,
} from '../../../../../state/people/people.types';

/** Pass additions and reviewed removals to one store for the visit. */
@Component({ selector: 'oc-group-detail-screen',
  imports: [
    SharedStateComponent, GroupDetailComponent, GroupAddPanelComponent, OverlayPanelComponent,
    GrainLoaderComponent,
  ],
  templateUrl: './group-detail-screen.component.html',
  styleUrl: './group-detail-screen.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush })
export class GroupDetailScreenComponent implements OnInit, OnDestroy
{
  /** Read the group selected by the current page address. */
  readonly groupId = input.required<string>();
  private readonly headingElement = viewChild<ElementRef<HTMLElement>>('detailHeading');
  private readonly addPanel = viewChild(GroupAddPanelComponent);
  protected readonly details = new GroupDetailStore(
    this.groupId, this.focusHeading.bind(this), this.focusAddPanel.bind(this),
  );
  protected readonly ScreenState = ScreenState;
  protected readonly ActionState = ActionState;
  protected readonly PeopleNotice = PeopleNotice;
  protected readonly MembershipSource = MembershipSource;
  protected readonly unnamedMember = 'member';
  protected readonly unnamedGroup = 'group';
  protected readonly isSharedAssistant = isSharedAssistant;
  protected readonly grantResourceLabel = grantResourceLabel;
  protected readonly reviewFocus = new DialogFocusStore();

  /** Wait for the group ID before reading the selected group. */
  ngOnInit(): void
  {
    void this.details.load();
  }

  /** End pending requests and scheduled focus work when leaving the group. */
  ngOnDestroy(): void
  {
    this.reviewFocus.clear();
    this.details.close();
  }

  /** Keep the originating button so focus can return when the review closes. */
  protected openReview(requested: RemoveRequested): void
  {
    const opened = this.details.openReview(requested.member);
    this.reviewFocus.rememberIfOpened(requested.opener, opened);
  }

  /** Return focus to the group heading after the member list changes. */
  private focusHeading(): void
  {
    const heading = this.headingElement();
    heading?.nativeElement.focus();
  }

  /** Focus the search field once Angular has displayed the panel. */
  private focusAddPanel(): void
  {
    const search = this.addPanel();
    search?.focus();
  }
}
