import { signal } from '@angular/core';
import { isOverviewReply, recordIdPattern, type OverviewAction, type OverviewPriority, type OverviewReply, type OverviewRow, type OverviewSource, type OverviewSourceName } from '@opencrane/protocol';
import { permittedOrganisationPages } from '../navigation/organisation-pages';
import type { OverviewControls } from './overview.types';

const sourceLabels: Record<OverviewSourceName, string> = {
  people: 'People & groups',
  providers: 'Model providers',
  integrations: 'Integrations',
  spending: 'Spending',
  memory: 'Memory checks',
  publication: 'Publication',
  routines: 'Routines',
};

const priorityLabels: Record<OverviewPriority, string> = {
  unknown: 'Outcome unknown',
  needs_input: 'Needs input',
  failure: 'Needs attention',
  ready: 'Ready',
};

const actionLabels: Record<OverviewAction, string> = {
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

/** Keep each overview page, its cursor and its permitted destinations together for one visit. */
export class OverviewStore
{
  /** Tell the current frame about changes to access without depending on its component. */
  private readonly controls: OverviewControls;
  /** Cancel the current read when navigation replaces this visit. */
  private readonly request = new AbortController();
  /** Cancel focus restoration if the refresh notice has disappeared with the page. */
  private focusTimer?: ReturnType<typeof globalThis.setTimeout>;
  private readonly rowsValue = signal<OverviewRow[]>([]);
  private readonly sourcesValue = signal<OverviewSource[]>([]);
  private readonly nextValue = signal<string | null>(null);
  private readonly loadedAtValue = signal<string | null>(null);
  private readonly stateValue = signal<'loading' | 'ready' | 'stale' | 'access'>('loading');
  private readonly modelsVisible = signal(false);
  private loading = false;
  private revoked = false;
  private generation = 0;

  readonly rows = this.rowsValue.asReadonly();
  readonly sources = this.sourcesValue.asReadonly();
  readonly next = this.nextValue.asReadonly();
  readonly loadedAt = this.loadedAtValue.asReadonly();
  readonly state = this.stateValue.asReadonly();
  readonly sourceLabels = sourceLabels;
  readonly priorityLabels = priorityLabels;
  readonly actionLabels = actionLabels;
  readonly destination = overviewDestination;

  /** Supply the frame and focus actions for this visit. */
  constructor(controls: OverviewControls)
  {
    this.controls = controls;
  }

  /** Ignore responses and scheduled focus changes once the page has closed. */
  close(): void
  {
    this.revoked = true;
    this.generation += 1;
    this.request.abort();
    globalThis.clearTimeout(this.focusTimer);
  }

  /** Display checked times in UTC and leave invalid dates unconfirmed. */
  readableTime(value: string | null): string {
    if (!validDate(value)) return 'Time not available';
    return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short',
      timeZone: 'UTC' }) + ' UTC';
  }

  /** Withhold an overall time when any source has yet to report a current result. */
  checkedAt(): string | null {
    const current = this.sources().filter(isCurrent);
    if (current.length !== this.sources().length || current.length === 0) return null;
    return this.sourceCheckedAt();
  }

  /** Use the earliest valid date among current sources. */
  sourceCheckedAt(): string | null {
    const current = this.sources().filter(isCurrent);
    const times = current.map(sourceTime);
    if (times.length === 0 || !times.every(validDate)) return null;
    times.sort();
    return times[0] ?? null;
  }

  /** Show an empty task list as complete only after the last page and a successful check. */
  allClear(): boolean {
    return this.state() === 'ready' && this.rows().length === 0 &&
      this.next() === null && this.checkedAt() !== null && !this.needsProvider();
  }

  /** Offer provider setup only when current data and all visible pages support that conclusion. */
  needsProvider(): boolean {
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
  unavailableSources(): OverviewSource[] {
    return this.sources().filter(isUnavailable);
  }

  /** Show dated evidence separately once its source is current. */
  readyRows(): OverviewRow[] {
    const ready: OverviewRow[] = [];
    for (const row of this.rows()) {
      if (row.priority === 'ready' && validDate(row.eventAt) && this.sourceIsCurrent(row)) {
        ready.push(row);
      }
    }
    return ready;
  }

  /** Preserve server order for tasks that still need attention. */
  taskRows(): OverviewRow[] {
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
  rowTitle(row: OverviewRow): string {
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
  async refresh(): Promise<void> {
    if (this.loading || this.revoked) return;
    await this.loadPage(undefined, false);
  }

  /** Follow the saved cursor only when the previous page has finished. */
  async more(): Promise<void> {
    const cursor = this.next();
    if (!cursor || this.loading || this.revoked) return;
    await this.loadPage(cursor, true);
  }

  /** Remove private rows and revoke the menu before late replies can restore them. */
  private clearAccess(): void {
    // Keep a refusal final, so a late successful reply cannot restore protected rows.
    this.revoked = true;
    this.generation += 1;
    this.rowsValue.set([]);
    this.sourcesValue.set([]);
    this.nextValue.set(null);
    this.loadedAtValue.set(null);
    this.stateValue.set('access');
    this.controls.accessLost();
  }

  /**
   * Refresh navigation permissions with each page and avoid repeating tasks shared by adjacent
   * pages.
   */
  private acceptPage(page: OverviewReply, append: boolean): void {
    const pages = permittedOrganisationPages(page.viewer, page.capabilities);
    this.modelsVisible.set(pages.includes('models'));
    this.controls.navigationReady(pages);
    if (append) {
      const seen = new Set(this.rows().map(rowKey));
      const unique: OverviewRow[] = [];
      for (const row of page.rows) {
        if (!seen.has(rowKey(row))) unique.push(row);
      }
      this.rowsValue.set([...this.rows(), ...unique]);
    } else {
      this.rowsValue.set(page.rows);
    }
    this.sourcesValue.set(page.sources);
    this.nextValue.set(page.next);
    this.loadedAtValue.set(new Date().toISOString());
    this.stateValue.set('ready');
  }

  /** Keep the last page and keyboard focus after an ordinary refresh failure. */
  private showStale(generation: number, refreshHadFocus: boolean): void {
    if (this.revoked || generation !== this.generation) return;
    this.stateValue.set('stale');
    if (refreshHadFocus)
    {
      this.focusTimer = globalThis.setTimeout(this.controls.focusStaleRefresh, 0);
    }
  }

  /** Restart once on an invalid cursor and reject replies from an earlier read. */
  private async loadPage(cursor: string | undefined, append: boolean): Promise<void> {
    this.loading = true;
    const generation = ++this.generation;
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const refreshHadFocus = this.controls.refreshHadFocus();
    try {
      const options = { signal: this.request.signal };
      const response = await fetch(`/api/org/overview${query}`, options);
      if (this.request.signal.aborted)
      {
        return;
      }
      if (response.status === 401 || response.status === 403) {
        this.clearAccess();
        return;
      }
      if (response.status === 400 && cursor) {
        // A changed source invalidates the saved cursor. Restart once at page one.
        this.loading = false;
        this.nextValue.set(null);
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
