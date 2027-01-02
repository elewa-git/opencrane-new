/** @file List the organisation’s tool connections, add-on requests and web access settings. */

import { ChangeDetectionStrategy, Component, type OnDestroy, type OnInit } from '@angular/core';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import { LoadState } from '../../../../../state/connection/reads/read-state.types';
import { newIntegrationAddress } from '../../../../../state/navigation/organisation/organisation-pages';
import { checkTimeLabel } from '../../../../../state/presentation';
import { InstallSource } from '../../../../../state/tools/installation/installation.types';
import {
  IntegrationRegisterStore,
} from '../../../../../state/tools/register/integration-register.store';
import {
  RegisterMessage, type RegisterTab, Tab,
} from '../../../../../state/tools/register/integration-register.types';
import { PresentationState } from '../../../core/presentation.types';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { nextTabIndex } from '../../../elements/tabs/next-tab';
import { IntegrationsAccessLostComponent } from '../elements/integrations-access-lost.component';
import { AddonRequestsComponent } from '../elements/requests/addon-requests.component';
import { WebDomainsComponent } from './web/web-domains.component';

/** Show the selected integration settings and replace them after a loss of access. */
@Component({
  selector: 'oc-integration-register',
  imports: [
    SharedStateComponent, GrainLoaderComponent, IntegrationsAccessLostComponent,
    AddonRequestsComponent, WebDomainsComponent,
  ],
  templateUrl: './integration-register.component.html',
  styleUrl: './integration-register.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationRegisterComponent implements OnInit, OnDestroy
{
  protected readonly LoadState = LoadState;
  protected readonly PresentationState = PresentationState;
  protected readonly RegisterMessage = RegisterMessage;
  protected readonly addIntegration = `${newIntegrationAddress}?source=${InstallSource.Catalogue}`;
  protected readonly tabs: readonly RegisterTab[] = [
    { id: Tab.All, label: 'All' },
    { id: Tab.Attention, label: 'Needs attention' },
    { id: Tab.Review, label: 'Pending review' },
  ];
  protected readonly skeletonWidths = ['48%', '65%', '54%', '72%'];
  protected readonly store = new IntegrationRegisterStore(this.focusAccessHeading.bind(this));

  /** Read the register when the page opens. */
  ngOnInit(): void
  {
    void this.store.load();
  }

  /** Stop the read so a late reply cannot restore protected rows. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Accept search text only from the input field. */
  protected searchChanged(event: Event): void
  {
    const input = event.target;
    if (!(input instanceof HTMLInputElement))
      return;
    this.store.searchFor(input.value);
  }

  /** Keep focus and the selected tab together during keyboard navigation. */
  protected tabKeydown(event: KeyboardEvent): void
  {
    const tabIds = this.tabs.map(tabId);
    const currentIndex = tabIds.indexOf(this.store.selectedTab());
    const nextIndex = nextTabIndex(event.key, currentIndex, tabIds.length);
    if (nextIndex < 0)
      return;
    event.preventDefault();
    const nextTab = tabIds[nextIndex];
    if (!nextTab)
      return;
    this.store.select(nextTab);
    const selected = globalThis.document.getElementById(`integrations-tab-${nextTab}`);
    selected?.focus();
  }

  /** Return focus to the input after clearing the filter. */
  protected clearSearch(): void
  {
    this.store.searchFor('');
    const search = globalThis.document.getElementById('integration-search');
    search?.focus();
  }

  /** Distinguish an unread tool list from a known count. */
  protected tools(row: IntegrationRow): string
  {
    if (row.toolsTotal === null)
      return 'Not read yet';
    return `${row.toolsAllowed} of ${row.toolsTotal} on Allow or Ask`;
  }

  /** Date the last successful read so retained results can be recognised. */
  protected loadedTime(): string
  {
    const value = this.store.loadedAt();
    if (!value)
      return '';
    return `${checkTimeLabel(value)} UTC`;
  }

  /** Leave the total unknown until the first successful read. */
  protected tabCount(count: number): string
  {
    if (!this.store.loadedAt())
      return '–';
    return `· ${count}`;
  }

  /** Explain why the selected category contains no servers. */
  protected emptyTabMessage(): string
  {
    if (this.store.selectedTab() === Tab.Attention)
      return 'No servers need attention';
    if (this.store.selectedTab() === Tab.Review)
      return 'No servers are pending review';
    return 'No integrations match the current view.';
  }

  /** Move focus only when a refusal replaces content the person could use. */
  private focusAccessHeading(): void
  {
    requestAnimationFrame(focusAccessHeading);
  }
}

/** Read the tab identifier for keyboard navigation. */
function tabId(tab: Pick<RegisterTab, 'id'>): Tab
{
  return tab.id;
}

/** Focus the refusal heading after Angular removes the register. */
function focusAccessHeading(): void
{
  const heading = globalThis.document.getElementById('integration-access-heading');
  heading?.focus();
}
