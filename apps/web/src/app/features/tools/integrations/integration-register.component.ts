/** @file List the organisation’s tool connections, add-on requests and web access settings. */

import { AddonRequestsComponent } from '../elements/requests/addon-requests.component';
import { WebDomainsComponent } from './web/web-domains.component';
import {
  ChangeDetectionStrategy, Component, type OnDestroy, type OnInit,
} from '@angular/core';
import type { IntegrationRow } from '@opencrane/protocol';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { IntegrationsAccessLostComponent } from '../elements/integrations-access-lost.component';
import {
  IntegrationRegisterStore,
} from '../../../../../state/tools/register/integration-register.store';
import type {
  RegisterTab, Tab,
} from '../../../../../state/tools/register/integration-register.types';

/** Show the selected integration settings and replace them after a loss of access. */
@Component({
  selector: 'oc-integration-register',
  imports: [
    SharedStateComponent, GrainLoaderComponent, IntegrationsAccessLostComponent, AddonRequestsComponent, WebDomainsComponent,
  ],
  templateUrl: './integration-register.component.html',
  styleUrl: './integration-register.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationRegisterComponent implements OnInit, OnDestroy {
  protected readonly tabs: readonly RegisterTab[] = [
    { id: 'all', label: 'All' },
    { id: 'attention', label: 'Needs attention' },
    { id: 'review', label: 'Pending review' },
  ];
  protected readonly skeletonWidths = ['48%', '65%', '54%', '72%'];
  protected readonly store = new IntegrationRegisterStore(this.focusAccessHeading.bind(this));

  /** Read the register when the page opens. */
  ngOnInit(): void {
    void this.store.load();
  }

  /** Stop the read so a late reply cannot restore protected rows. */
  ngOnDestroy(): void {
    this.store.close();
  }

  /** Accept search text only from the input field. */
  protected searchChanged(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    this.store.searchFor(input.value);
  }

  /** Keep focus and the selected tab together during keyboard navigation. */
  protected tabKeydown(event: KeyboardEvent): void {
    const tabIds = this.tabs.map(tabId);
    const currentIndex = tabIds.indexOf(this.store.selectedTab());
    let nextIndex = -1;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabIds.length - 1;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabIds.length;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex + tabIds.length - 1) % tabIds.length;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextTab = tabIds[nextIndex];
    if (!nextTab) return;
    this.store.select(nextTab);
    globalThis.document.getElementById(`integrations-tab-${nextTab}`)?.focus();
  }

  /** Return focus to the input after clearing the filter. */
  protected clearSearch(): void {
    this.store.searchFor('');
    globalThis.document.getElementById('integration-search')?.focus();
  }

  /** Distinguish an unread tool list from a known count. */
  protected tools(row: IntegrationRow): string {
    if (row.toolsTotal === null) return 'Not read yet';
    return `${row.toolsAllowed} of ${row.toolsTotal} on Allow or Ask`;
  }

  /** Date the last successful read so retained results can be recognised. */
  protected loadedTime(): string {
    const value = this.store.loadedAt();
    if (!value) return '';
    const options: Intl.DateTimeFormatOptions = {
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
    };
    return `${new Date(value).toLocaleTimeString('en-GB', options)} UTC`;
  }

  /** Leave the total unknown until the first successful read. */
  protected tabCount(count: number): string {
    if (!this.store.loadedAt()) return '–';
    return `· ${count}`;
  }

  /** Explain why the selected category contains no servers. */
  protected emptyTabMessage(): string {
    if (this.store.selectedTab() === 'attention') return 'No servers need attention';
    if (this.store.selectedTab() === 'review') return 'No servers are pending review';
    return 'No integrations match the current view.';
  }

  /** Move focus only when a refusal replaces content the person could use. */
  private focusAccessHeading(): void {
    requestAnimationFrame(focusAccessHeading);
  }
}

/** Read the tab identifier for keyboard navigation. */
function tabId(tab: Pick<RegisterTab, 'id'>): Tab {
  return tab.id;
}

/** Focus the refusal heading after Angular removes the register. */
function focusAccessHeading(): void {
  globalThis.document.getElementById('integration-access-heading')?.focus();
}
