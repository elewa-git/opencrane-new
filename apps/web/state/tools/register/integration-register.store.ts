/** @file Load and filter the administrator’s list of integrations. */

import { computed, signal } from '@angular/core';
import { integrationsResponseSchema, type IntegrationRow } from '@opencrane/protocol';
import { LoadState } from '../../connection/reads/read-state.types';
import { needsAttention, needsReview } from './integration-filters';
import { RegisterMessage, Tab } from './integration-register.types';

/** Keep the latest permitted rows and describe the results of a search. */
export class IntegrationRegisterStore
{
  private readonly rowsValue = signal<IntegrationRow[]>([]);
  private readonly selectedTabValue = signal<Tab>(Tab.All);
  private readonly loadStateValue = signal<LoadState>(LoadState.Loading);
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
  constructor(focusAccessHeading: () => void)
  {
    this.focusAccessHeading = focusAccessHeading;
  }

  /** Count the rows in a tab before applying the search text. */
  filterCount(tab: Tab): number
  {
    if (tab === Tab.Attention)
      return this.attention().length;
    if (tab === Tab.Review)
      return this.reviews().length;
    return this.rows().length;
  }

  /** Keep servers that need action visible together. */
  private attentionRows(): IntegrationRow[]
  {
    const rows = this.rows();
    return rows.filter(needsAttention);
  }

  /** Find servers whose status calls for a review. */
  private reviewRows(): IntegrationRow[]
  {
    const rows = this.rows();
    return rows.filter(needsReview);
  }

  /** Start with the complete set for the selected tab. */
  private selectedRows(): IntegrationRow[]
  {
    if (this.selectedTab() === Tab.Attention)
      return this.attention();
    if (this.selectedTab() === Tab.Review)
      return this.reviews();
    return this.rows();
  }

  /** Search the selected tab without changing its total. */
  private filteredRows(): IntegrationRow[]
  {
    const search = this.search();
    const trimmed = search.trim();
    const query = trimmed.toLocaleLowerCase('en-GB');
    if (!query)
      return this.tabRows();
    const matchingRows: IntegrationRow[] = [];
    for (const row of this.tabRows()) {
      if (this.rowMatches(row, query))
        matchingRows.push(row);
    }
    return matchingRows;
  }

  /** Match the name and source without regard to letter case. */
  private rowMatches(row: IntegrationRow, query: string): boolean
  {
    const searchableText = [row.name, row.source.label, row.source.detail];
    for (const value of searchableText) {
      const folded = value.toLocaleLowerCase('en-GB');
      if (folded.includes(query))
        return true;
    }
    return false;
  }

  /** Announce the current load, filter and search result. */
  private announcementText(): string
  {
    if (this.loadState() === LoadState.Loading)
      return RegisterMessage.Loading;
    if (this.loadState() === LoadState.Retrying) {
      if (this.loadedAt())
        return RegisterMessage.Refreshing;
      return RegisterMessage.Waiting;
    }
    if (this.loadState() === LoadState.Failed && !this.loadedAt()) {
      return RegisterMessage.Unavailable;
    }
    if (this.loadState() === LoadState.Failed) {
      return "We couldn't refresh the list. Showing the last successful read.";
    }
    if (!this.loadedAt())
      return '';
    const count = this.visibleRows().length;
    if (this.selectedTab() === Tab.Attention) {
      if (count === 1)
        return '1 integration needs attention';
      return `${count} integrations need attention`;
    }
    if (this.selectedTab() === Tab.Review) {
      if (count === 1)
        return '1 integration pending review';
      return `${count} integrations pending review`;
    }
    if (count === 1)
      return '1 integration';
    return `${count} integrations`;
  }

  /** Stop the read so a late reply cannot restore protected rows. */
  close(): void
  {
    this.request.abort();
  }

  /** Switch the list to the requested tab. */
  select(tab: Tab): void
  {
    this.selectedTabValue.set(tab);
  }

  /** Keep the search text with the selected tab for this visit. */
  searchFor(value: string): void
  {
    this.searchValue.set(value);
  }

  /** Avoid starting another read while the register is still loading. */
  refresh(): void
  {
    if (this.loadState() === LoadState.Loading || this.loadState() === LoadState.Retrying)
      return;
    this.loadStateValue.set(LoadState.Retrying);
    void this.load();
  }

  /** Keep dated rows on temporary failure and discard them on access refusal. */
  async load(): Promise<void>
  {
    try {
      const response = await fetch('/api/org/integrations', {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (this.request.signal.aborted)
        return;
      if (response.status === 401 || response.status === 403) {
        this.clearProtectedContent();
        this.loadStateValue.set(LoadState.Access);
        if (this.hasShownProtectedContent())
          this.focusAccessHeading();
        return;
      }
      if (!response.ok)
        throw new Error('read failed');
      const result = integrationsResponseSchema.parse(await response.json());
      if (this.request.signal.aborted)
        return;
      this.rowsValue.set(result.rows);
      this.loadedAtValue.set(result.loadedAt);
      this.loadStateValue.set(LoadState.Ready);
      this.hasShownProtectedContentValue.set(true);
    } catch {
      if (this.request.signal.aborted)
        return;
      this.loadStateValue.set(LoadState.Failed);
    }
  }

  /** Remove private rows, the time of the read and the search text together. */
  private clearProtectedContent(): void
  {
    this.rowsValue.set([]);
    this.loadedAtValue.set(undefined);
    this.searchValue.set('');
  }
}
