import { AddonRequests } from '../elements/addon-requests.component';
import { WebDomains } from './web-domains.component';
import {
  ChangeDetectionStrategy, Component, computed, signal, type OnDestroy, type OnInit,
} from '@angular/core';
import { integrationsResponseSchema, type IntegrationRow } from '@opencrane/protocol';
import { SharedState } from '../../../shared-state/shared-state';
import { GrainLoader } from '../../../ui/grain-loader';
import { IntegrationsAccessLost } from '../elements/integrations-access-lost.component';
import { needsAttention, needsReview } from './integration-status';

type Tab = 'all' | 'attention' | 'review';
type LoadState = 'loading' | 'ready' | 'failed' | 'retrying' | 'access';

@Component({
  selector: 'oc-integration-register',
  imports: [SharedState, GrainLoader, IntegrationsAccessLost, AddonRequests, WebDomains],
  templateUrl: './integration-register.component.html',
  styleUrl: './integration-register.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationRegister implements OnInit, OnDestroy {
  protected readonly tabs: readonly { id: Tab; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'attention', label: 'Needs attention' },
    { id: 'review', label: 'Pending review' },
  ];
  protected readonly skeletonWidths = ['48%', '65%', '54%', '72%'];
  protected readonly rows = signal<IntegrationRow[]>([]);
  protected readonly selectedTab = signal<Tab>('all');
  protected readonly loadState = signal<LoadState>('loading');
  protected readonly loadedAt = signal<string | undefined>(undefined);
  protected readonly search = signal('');
  protected readonly hasShownProtectedContent = signal(false);
  protected readonly needsReview = needsReview;
  protected readonly attention = computed(this.attentionRows.bind(this));
  protected readonly reviews = computed(this.reviewRows.bind(this));
  protected readonly tabRows = computed(this.selectedRows.bind(this));
  protected readonly visibleRows = computed(this.filteredRows.bind(this));
  protected readonly announcement = computed(this.announcementText.bind(this));

  private readonly request = new AbortController();

  /** Count the rows in a tab before applying the search text. */
  protected filterCount(tab: Tab): number {
    if (tab === 'attention') return this.attention().length;
    if (tab === 'review') return this.reviews().length;
    return this.rows().length;
  }

  /** Keep servers that need action visible together. */
  private attentionRows(): IntegrationRow[] {
    return this.rows().filter(needsAttention);
  }

  /** Find servers whose status calls for a review. */
  private reviewRows(): IntegrationRow[] {
    return this.rows().filter(needsReview);
  }

  /** Start with the complete set for the selected tab. */
  private selectedRows(): IntegrationRow[] {
    if (this.selectedTab() === 'attention') return this.attention();
    if (this.selectedTab() === 'review') return this.reviews();
    return this.rows();
  }

  /** Search the selected tab without changing its total. */
  private filteredRows(): IntegrationRow[] {
    const query = this.search().trim().toLocaleLowerCase('en-GB');
    if (!query) return this.tabRows();
    const matchingRows: IntegrationRow[] = [];
    for (const row of this.tabRows()) {
      if (this.rowMatches(row, query)) matchingRows.push(row);
    }
    return matchingRows;
  }

  /** Match the name and source without regard to letter case. */
  private rowMatches(row: IntegrationRow, query: string): boolean {
    const searchableText = [row.name, row.source.label, row.source.detail];
    for (const value of searchableText) {
      if (value.toLocaleLowerCase('en-GB').includes(query)) return true;
    }
    return false;
  }

  /** Announce the current load, filter and search result. */
  private announcementText(): string {
    if (this.loadState() === 'loading') return 'Loading integrations…';
    if (this.loadState() === 'retrying') {
      if (this.loadedAt()) return 'Refreshing the integrations list…';
      return 'Waiting for the list to load.';
    }
    if (this.loadState() === 'failed' && !this.loadedAt()) {
      return 'The organisation register is unavailable.';
    }
    if (this.loadState() === 'failed') {
      return "We couldn't refresh the list. Showing the last successful read.";
    }
    if (!this.loadedAt()) return '';
    const count = this.visibleRows().length;
    if (this.selectedTab() === 'attention') {
      return count === 1 ? '1 integration needs attention' : `${count} integrations need attention`;
    }
    if (this.selectedTab() === 'review') {
      return count === 1 ? '1 integration pending review' : `${count} integrations pending review`;
    }
    if (count === 1) return '1 integration';
    return `${count} integrations`;
  }

  /** Read the register when the page opens. */
  ngOnInit(): void {
    void this.load();
  }

  /** Stop the read so a late reply cannot restore protected rows. */
  ngOnDestroy(): void {
    // Stop the read so a removed page cannot use protected rows from an old reply.
    this.request.abort();
  }

  /** Switch the list to the requested tab. */
  protected select(tab: Tab): void {
    this.selectedTab.set(tab);
  }

  /** Accept search text only from the input field. */
  protected searchChanged(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    this.search.set(input.value);
  }

  /** Avoid starting another read while the register is still loading. */
  protected refresh(): void {
    if (this.loadState() === 'loading' || this.loadState() === 'retrying') return;
    this.loadState.set('retrying');
    void this.load();
  }

  /** Keep focus and the selected tab together during keyboard navigation. */
  protected tabKeydown(event: KeyboardEvent): void {
    const tabIds = this.tabs.map(tabId);
    const currentIndex = tabIds.indexOf(this.selectedTab());
    let nextIndex = -1;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabIds.length - 1;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabIds.length;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex + tabIds.length - 1) % tabIds.length;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextTab = tabIds[nextIndex];
    if (!nextTab) return;
    this.select(nextTab);
    globalThis.document.getElementById(`integrations-tab-${nextTab}`)?.focus();
  }

  /** Return focus to the input after clearing the filter. */
  protected clearSearch(): void {
    this.search.set('');
    globalThis.document.getElementById('integration-search')?.focus();
  }

  /** Distinguish an unread tool list from a known count. */
  protected tools(row: IntegrationRow): string {
    if (row.toolsTotal === null) return 'Not read yet';
    return `${row.toolsAllowed} of ${row.toolsTotal} on Allow or Ask`;
  }

  /** Date the last successful read so retained results can be recognised. */
  protected loadedTime(): string {
    const value = this.loadedAt();
    if (!value) return '';
    const options: Intl.DateTimeFormatOptions = {
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
    };
    return `${new Date(value).toLocaleTimeString('en-GB', options)} UTC`;
  }

  /** Leave the total unknown until the first successful read. */
  protected tabCount(count: number): string {
    if (!this.loadedAt()) return '–';
    return `· ${count}`;
  }

  /** Explain why the selected category contains no servers. */
  protected emptyTabMessage(): string {
    if (this.selectedTab() === 'attention') return 'No servers need attention';
    if (this.selectedTab() === 'review') return 'No servers are pending review';
    return 'No integrations match the current view.';
  }

  /** Keep dated rows on temporary failure and discard them on access refusal. */
  private async load(): Promise<void> {
    try {
      const response = await fetch('/api/org/integrations', {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (this.request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        this.clearProtectedContent();
        this.loadState.set('access');
        this.focusAccessHeading();
        return;
      }
      if (!response.ok) throw new Error('read failed');
      const raw: unknown = await response.json();
      if (this.request.signal.aborted) return;
      const result = integrationsResponseSchema.parse(raw);
      this.rows.set(result.rows);
      this.loadedAt.set(result.loadedAt);
      this.loadState.set('ready');
      this.hasShownProtectedContent.set(true);
    } catch {
      if (this.request.signal.aborted) return;
      this.loadState.set('failed');
    }
  }

  /** Remove private rows, the time of the read and the search text together. */
  private clearProtectedContent(): void {
    this.rows.set([]);
    this.loadedAt.set(undefined);
    this.search.set('');
  }

  /** Move focus only when a refusal replaces content the person could use. */
  private focusAccessHeading(): void {
    if (!this.hasShownProtectedContent()) return;
    requestAnimationFrame(focusAccessHeading);
  }
}

/** Read the tab identifier for keyboard navigation. */
function tabId(tab: { id: Tab }): Tab {
  return tab.id;
}

/** Focus the refusal heading after Angular removes the register. */
function focusAccessHeading(): void {
  globalThis.document.getElementById('integration-access-heading')?.focus();
}
