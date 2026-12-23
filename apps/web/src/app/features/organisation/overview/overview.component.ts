import { recordIdPattern } from '@opencrane/protocol';
import { ChangeDetectionStrategy, Component, output, signal, type OnInit } from '@angular/core';
import { permittedOrganisationPages, type OrganisationPage } from '../../../../../state/navigation/organisation-pages';

type Priority = 'unknown' | 'needs_input' | 'failure' | 'ready';
type SourceName = 'people' | 'providers' | 'integrations' | 'spending' |
  'memory' | 'publication' | 'routines';
type Action = 'check_status' | 'review_tools' | 'view_invitation_links' | 'view_evidence';

interface OverviewRow {
  id: string;
  source: SourceName;
  priority: Priority;
  eventAt: string | null;
  action: Action;
  href: string;
  affectedPeople?: string;
}

interface OverviewSource {
  name: SourceName;
  status: 'current' | 'applying' | 'unavailable';
  checkedAt: string;
}

interface OverviewReply {
  rows: OverviewRow[];
  next: string | null;
  allClear: boolean;
  sources: OverviewSource[];
  viewer: unknown;
  capabilities: unknown;
}

/** Check the page lists, menu inputs and cursor before reading an overview. */
function isOverviewReply(value: unknown): value is OverviewReply {
  if (value === null || typeof value !== 'object') return false;
  if (!('rows' in value) || !Array.isArray(value.rows)) return false;
  if (!('sources' in value) || !Array.isArray(value.sources)) return false;
  if (!('viewer' in value) || !('capabilities' in value)) return false;
  if (!('next' in value) || !(value.next === null || typeof value.next === 'string')) {
    return false;
  }
  return true;
}

const sourceLabels: Record<SourceName, string> = {
  people: 'People & groups',
  providers: 'Model providers',
  integrations: 'Integrations',
  spending: 'Spending',
  memory: 'Memory checks',
  publication: 'Publication',
  routines: 'Routines',
};

const priorityLabels: Record<Priority, string> = {
  unknown: 'Outcome unknown',
  needs_input: 'Needs input',
  failure: 'Needs attention',
  ready: 'Ready',
};

const actionLabels: Record<Action, string> = {
  check_status: 'Check status',
  review_tools: 'Review tools',
  view_invitation_links: 'View people',
  view_evidence: 'View evidence',
};

/** Require a usable check time before describing a result as current. */
function validDate(value: string | null | undefined): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

/** Check the saved identifier before placing it in a spending link. */
function safeReference(value: string): boolean {
  return recordIdPattern.test(value);
}

/** Read the provider ID only from an expected provider address. */
function providerReference(row: OverviewRow): string | undefined {
  const match = /^\/org\/providers\/([\w-]{1,200})$/u.exec(row.href);
  return match?.[1];
}

/** Offer only recognised browser destinations for evidence returned by the server. */
export function overviewDestination(row: OverviewRow): string | undefined {
  if (row.source === 'people' && row.href === '/org/people') return row.href;
  if (row.source === 'providers') {
    const providerId = providerReference(row);
    if (providerId) return `/org/models?provider=${encodeURIComponent(providerId)}`;
  }
  if (row.source === 'integrations' &&
      /^\/org\/integrations\/[\w-]{1,200}$/u.test(row.href)) return row.href;
  if (row.source === 'spending' && row.href.startsWith('/api/org/effects/')) {
    const reference = row.href.slice('/api/org/effects/'.length);
    if (safeReference(reference)) return `/org/spending?effect=${encodeURIComponent(reference)}`;
  }
  if ((row.source === 'memory' || row.source === 'routines') &&
      row.href.startsWith('/api/org/history/')) {
    const reference = row.href.slice('/api/org/history/'.length);
    if (/^[a-f0-9]{32}$/u.test(reference)) {
      return `/org/history?reference=${encodeURIComponent(reference)}`;
    }
  }
  return undefined;
}

/** Keep separate sources distinct even when two tasks share an ID. */
function rowKey(row: OverviewRow): string {
  return `${row.source}:${row.id}`;
}

/** Include only completed checks when computing the last check time. */
function isCurrent(source: OverviewSource): boolean {
  return source.status === 'current';
}

/** Identify the sources whose tasks may be missing. */
function isUnavailable(source: OverviewSource): boolean {
  return source.status === 'unavailable';
}

/** Use the time the source was checked independently of the event date. */
function sourceTime(source: OverviewSource): string {
  return source.checkedAt;
}

/** Restore focus when the stale notice replaces the original refresh button. */
function focusStaleRefresh(): void {
  document.querySelector<HTMLButtonElement>('.overview-notice.stale button')?.focus();
}

@Component({
  selector: 'oc-overview',
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverviewScreen implements OnInit {
  readonly accessLost = output<void>();
  readonly navigationReady = output<readonly OrganisationPage[]>();
  protected readonly rows = signal<OverviewRow[]>([]);
  protected readonly sources = signal<OverviewSource[]>([]);
  protected readonly next = signal<string | null>(null);
  protected readonly loadedAt = signal<string | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'stale' | 'access'>('loading');
  protected readonly sourceLabels = sourceLabels;
  protected readonly priorityLabels = priorityLabels;
  protected readonly actionLabels = actionLabels;
  protected readonly destination = overviewDestination;
  private readonly modelsVisible = signal(false);
  private loading = false;
  private revoked = false;
  private generation = 0;

  /** Request the first page when the organisation overview opens. */
  ngOnInit(): void {
    void this.refresh();
  }

  /** Display checked times in UTC and leave invalid dates unconfirmed. */
  protected readableTime(value: string | null): string {
    if (!validDate(value)) return 'Time not available';
    return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short',
      timeZone: 'UTC' }) + ' UTC';
  }

  /** Withhold an overall time when any source has yet to report a current result. */
  protected checkedAt(): string | null {
    const current = this.sources().filter(isCurrent);
    if (current.length !== this.sources().length || current.length === 0) return null;
    return this.sourceCheckedAt();
  }

  /** Use the earliest valid date among current sources. */
  protected sourceCheckedAt(): string | null {
    const current = this.sources().filter(isCurrent);
    const times = current.map(sourceTime);
    if (times.length === 0 || !times.every(validDate)) return null;
    times.sort();
    return times[0] ?? null;
  }

  /** Show an empty task list as complete only after the last page and a successful check. */
  protected allClear(): boolean {
    return this.state() === 'ready' && this.rows().length === 0 &&
      this.next() === null && this.checkedAt() !== null && !this.needsProvider();
  }

  /** Offer provider setup only when current data and all visible pages support that conclusion. */
  protected needsProvider(): boolean {
    // A provider may be on a later page, even when its data is current.
    if (this.state() !== 'ready' || this.next() !== null || !this.modelsVisible()) return false;
    for (const row of this.rows()) {
      if (row.source === 'providers') return false;
    }
    for (const source of this.sources()) {
      if (source.name === 'providers') return isCurrent(source) && validDate(source.checkedAt);
    }
    return false;
  }

  /** List sources the page could not check without hiding available results. */
  protected unavailableSources(): OverviewSource[] {
    return this.sources().filter(isUnavailable);
  }

  /** Show dated evidence separately once its source is current. */
  protected readyRows(): OverviewRow[] {
    const ready: OverviewRow[] = [];
    for (const row of this.rows()) {
      if (row.priority === 'ready' && validDate(row.eventAt) && this.sourceIsCurrent(row)) {
        ready.push(row);
      }
    }
    return ready;
  }

  /** Preserve server order for tasks that still need attention. */
  protected taskRows(): OverviewRow[] {
    const tasks: OverviewRow[] = [];
    for (const row of this.rows()) {
      if (row.priority !== 'ready') tasks.push(row);
    }
    return tasks;
  }

  /** Require a dated successful check from the same source as the row. */
  private sourceIsCurrent(row: OverviewRow): boolean {
    for (const source of this.sources()) {
      if (source.name === row.source) {
        return source.status === 'current' && validDate(source.checkedAt);
      }
    }
    return false;
  }

  /** Name the task using its source and distinguish ready items from those needing attention. */
  protected rowTitle(row: OverviewRow): string {
    if (row.source === 'people') return 'Invitation needs attention';
    if (row.source === 'providers') {
      const providerId = providerReference(row);
      return providerId ? `Model provider ${providerId} check` : 'Model provider check';
    }
    if (row.source === 'integrations') {
      return row.priority === 'ready' ? 'Integration tools' : 'Integration tools need review';
    }
    if (row.source === 'routines' && row.priority === 'ready') return 'Routine run';
    if (row.source === 'spending') return 'Spending effect needs checking';
    if (row.source === 'memory') return 'Memory check needs attention';
    return `${sourceLabels[row.source]} needs attention`;
  }

  /** Avoid overlapping requests and stop after an access refusal. */
  protected async refresh(): Promise<void> {
    if (this.loading || this.revoked) return;
    await this.loadPage(undefined, false);
  }

  /** Follow the saved cursor only when the previous page has finished. */
  protected async more(): Promise<void> {
    const cursor = this.next();
    if (!cursor || this.loading || this.revoked) return;
    await this.loadPage(cursor, true);
  }

  /** Remove private rows and revoke the menu before late replies can restore them. */
  private clearAccess(): void {
    // Keep a refusal final, so a late successful reply cannot restore protected rows.
    this.revoked = true;
    this.generation += 1;
    this.rows.set([]);
    this.sources.set([]);
    this.next.set(null);
    this.loadedAt.set(null);
    this.state.set('access');
    this.accessLost.emit();
  }

  /**
   * Refresh navigation permissions with each page and avoid repeating tasks shared by adjacent
   * pages.
   */
  private acceptPage(page: OverviewReply, append: boolean): void {
    const pages = permittedOrganisationPages(page.viewer, page.capabilities);
    this.modelsVisible.set(pages.includes('models'));
    this.navigationReady.emit(pages);
    if (append) {
      const seen = new Set(this.rows().map(rowKey));
      const unique: OverviewRow[] = [];
      for (const row of page.rows) {
        if (!seen.has(rowKey(row))) unique.push(row);
      }
      this.rows.set([...this.rows(), ...unique]);
    } else {
      this.rows.set(page.rows);
    }
    this.sources.set(page.sources);
    this.next.set(page.next);
    this.loadedAt.set(new Date().toISOString());
    this.state.set('ready');
  }

  /** Keep the last page and keyboard focus after an ordinary refresh failure. */
  private showStale(generation: number, refreshHadFocus: boolean): void {
    if (this.revoked || generation !== this.generation) return;
    this.state.set('stale');
    if (refreshHadFocus) globalThis.setTimeout(focusStaleRefresh, 0);
  }

  /** Restart once on an invalid cursor and reject replies from an earlier read. */
  private async loadPage(cursor: string | undefined, append: boolean): Promise<void> {
    this.loading = true;
    const generation = ++this.generation;
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const refreshHadFocus = document.activeElement?.matches('.overview-heading button') === true;
    try {
      const response = await fetch(`/api/org/overview${query}`);
      if (response.status === 401 || response.status === 403) {
        this.clearAccess();
        return;
      }
      if (response.status === 400 && cursor) {
        // A changed source invalidates the saved cursor. Restart once at page one.
        this.loading = false;
        this.next.set(null);
        await this.loadPage(undefined, false);
        return;
      }
      if (!response.ok) throw new Error('Overview unavailable');
      const page: unknown = await response.json();
      if (this.revoked || generation !== this.generation) return;
      if (!isOverviewReply(page)) {
        throw new Error('Invalid overview response');
      }
      this.acceptPage(page, append);
    } catch {
      this.showStale(generation, refreshHadFocus);
    } finally {
      if (generation === this.generation) this.loading = false;
    }
  }
}
