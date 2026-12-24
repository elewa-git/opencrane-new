/** @file Load and filter the administrator’s list of integrations. */

import { computed, signal } from '@angular/core';
import { integrationsResponseSchema, type IntegrationRow } from '@opencrane/protocol';
import { needsAttention, needsReview } from './integration-filters';

/** Choose the full register, integrations needing attention or those awaiting review. */
export type Tab = 'all' | 'attention' | 'review';
type LoadState = 'loading' | 'ready' | 'failed' | 'retrying' | 'access';

/** Keep the latest permitted rows and describe the results of a search. */
export class IntegrationRegisterStore {
  private readonly rowsValue = signal<IntegrationRow[]>([]);
  private readonly selectedTabValue = signal<Tab>('all');
  private readonly loadStateValue = signal<LoadState>('loading');
  private readonly loadedAtValue = signal<string | undefined>(undefined);
  private readonly searchValue = signal('');
  private readonly hasShownProtectedContentValue = signal(false);

  /** List the integrations returned by the last successful read. */
  readonly rows = this.rowsValue.asReadonly();
  /** Choose the subset to search before matching the text. */
  readonly selectedTab = this.selectedTabValue.asReadonly();
  /** Tell the page whether to show results, progress, a retry or an access refusal. */
  readonly loadState = this.loadStateValue.asReadonly();
  /** Date the last successful load so the page can identify older results. */
  readonly loadedAt = this.loadedAtValue.asReadonly();
  /** Keep the search text the administrator entered. */
  readonly search = this.searchValue.asReadonly();
  private readonly hasShownProtectedContent = this.hasShownProtectedContentValue.asReadonly();
  /** Identify integrations that need another review. */
  readonly needsReview = needsReview;
  private readonly attention = computed(this.attentionRows.bind(this));
  private readonly reviews = computed(this.reviewRows.bind(this));
  private readonly tabRows = computed(this.selectedRows.bind(this));
  /** Show rows matching both the selected tab and the search text. */
  readonly visibleRows = computed(this.filteredRows.bind(this));
  /** Describe the result count for screen reader users. */
  readonly announcement = computed(this.announcementText.bind(this));

  private readonly request = new AbortController();
  private readonly focusAccessHeading: () => void;

  /** Let the page move focus after a refusal replaces the list. */
  constructor(focusAccessHeading: () => void) {
    this.focusAccessHeading = focusAccessHeading;
  }

  /** Count the rows in a tab before applying the search text. */
  filterCount(tab: Tab): number {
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

  /** Stop the read so a late reply cannot restore protected rows. */
  close(): void {
    this.request.abort();
  }

  /** Switch the list to the requested tab. */
  select(tab: Tab): void {
    this.selectedTabValue.set(tab);
  }

  /** Keep the search text with the selected tab for this visit. */
  searchFor(value: string): void {
    this.searchValue.set(value);
  }

  /** Avoid starting another read while the register is still loading. */
  refresh(): void {
    if (this.loadState() === 'loading' || this.loadState() === 'retrying') return;
    this.loadStateValue.set('retrying');
    void this.load();
  }

  /** Keep dated rows on temporary failure and discard them on access refusal. */
  async load(): Promise<void> {
    try {
      const response = await fetch('/api/org/integrations', {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (this.request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        this.clearProtectedContent();
        this.loadStateValue.set('access');
        if (this.hasShownProtectedContent()) this.focusAccessHeading();
        return;
      }
      if (!response.ok) throw new Error('read failed');
      const result = integrationsResponseSchema.parse(await response.json());
      if (this.request.signal.aborted) return;
      this.rowsValue.set(result.rows);
      this.loadedAtValue.set(result.loadedAt);
      this.loadStateValue.set('ready');
      this.hasShownProtectedContentValue.set(true);
    } catch {
      if (this.request.signal.aborted) return;
      this.loadStateValue.set('failed');
    }
  }

  /** Remove private rows, the time of the read and the search text together. */
  private clearProtectedContent(): void {
    this.rowsValue.set([]);
    this.loadedAtValue.set(undefined);
    this.searchValue.set('');
  }
}
