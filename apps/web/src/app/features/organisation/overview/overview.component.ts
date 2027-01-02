/** @file Show an administrator the tasks that need attention across the organisation. */
import {
  ChangeDetectionStrategy, Component, output, type OnDestroy, type OnInit,
} from '@angular/core';
import { OverviewPriority, OverviewSourceName } from '@opencrane/protocol-organisation-overview/values';
import type { OrganisationPage } from '../../../../../state/navigation/organisation/organisation-pages.types';
import { OverviewStore } from '../../../../../state/organisation/overview.store';
import { OverviewState } from '../../../../../state/organisation/overview.types';

/** Detect whether a failed refresh would leave the keyboard user without a focused button. */
function _refreshHadFocus(): boolean
{
  return document.activeElement?.matches('.overview-heading button') === true;
}

/** Restore focus when the stale notice replaces the original refresh button. */
function _focusStaleRefresh(): void
{
  document.querySelector<HTMLButtonElement>('.overview-notice.stale button')?.focus();
}

/** Show the organisation's tasks and keep focus on Refresh when the list becomes stale. */
@Component({
  selector: 'oc-overview',
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverviewComponent implements OnInit, OnDestroy
{

  /** Tell the parent to hide links immediately on a refusal. */
  readonly accessLost = output<void>();

  /** Replace the menu with the latest checked destinations. */
  readonly navigationReady = output<readonly OrganisationPage[]>();

  /** Select the correct notice for this visit. */
  protected readonly viewState = OverviewState;

  /** Distinguish the status of one task from the state of the whole page. */
  protected readonly priority = OverviewPriority;

  /** Label a provider check without implying chat is available. */
  protected readonly sourceName = OverviewSourceName;

  /** Keep keyboard and menu work on the current page. */
  private readonly controls = {
    refreshHadFocus: _refreshHadFocus,
    focusStaleRefresh: _focusStaleRefresh,
    accessLost: this.accessLost.emit.bind(this.accessLost),
    navigationReady: this.navigationReady.emit.bind(this.navigationReady),
  };

  /** Keep this visit independent of the next organisation read. */
  protected readonly store = new OverviewStore(this.controls);

  /** Request the first page when the organisation overview opens. */
  ngOnInit(): void
  {
    void this.store.refresh();
  }

  /** Stop a previous reply from updating a new menu or moving its focus. */
  ngOnDestroy(): void
  {
    this.store.close();
  }
}
