/** @file Load organisation activity and offer links only to recognised destinations. */

import { signal } from '@angular/core';
import { overviewReplySchema } from '@opencrane/protocol-organisation-overview';
import type {
  OverviewReply, OverviewRow, OverviewSource,
} from '@opencrane/protocol-organisation-overview/types';
import {
  OverviewAction, OverviewPriority, OverviewSourceName, OverviewSourceStatus,
} from '@opencrane/protocol-organisation-overview/values';
import { isRecordId } from '@opencrane/protocol-record-ids';
import { peopleAddress, permittedOrganisationPages } from '../navigation/organisation/organisation-pages';
import { OrganisationPage } from '../navigation/organisation/organisation-pages.types';
import { OverviewState, type OverviewControls } from './overview.types';

// A bad cursor can restart once. A missing session or permission ends the visit.
const invalidCursorStatus = 400;
const sessionRequiredStatus = 401;
const accessRefusedStatus = 403;

/** Accept evidence only from the expected API addresses. */
const providerPrefix = '/org/providers/';
const integrationPrefix = '/org/integrations/';
const spendingPrefix = '/api/org/effects/';
const historyPrefix = '/api/org/history/';

/** Use the same source names for tasks and notices about unavailable data. */
const sourceLabels: Record<OverviewSourceName, string> = {
  [OverviewSourceName.People]: 'People & groups',
  [OverviewSourceName.Providers]: 'Model providers',
  [OverviewSourceName.Integrations]: 'Integrations',
  [OverviewSourceName.Spending]: 'Spending',
  [OverviewSourceName.Memory]: 'Memory checks',
  [OverviewSourceName.Publication]: 'Publication',
  [OverviewSourceName.Routines]: 'Routines',
};

/** Explain why each row appears in the list. */
const priorityLabels: Record<OverviewPriority, string> = {
  [OverviewPriority.Unknown]: 'Outcome unknown',
  [OverviewPriority.NeedsInput]: 'Needs input',
  [OverviewPriority.Failure]: 'Needs attention',
  [OverviewPriority.Ready]: 'Ready',
};

/** Describe what each link opens. */
const actionLabels: Record<OverviewAction, string> = {
  [OverviewAction.CheckStatus]: 'Check status',
  [OverviewAction.ReviewTools]: 'Review tools',
  [OverviewAction.ViewInvitationLinks]: 'View people',
  [OverviewAction.ViewEvidence]: 'View evidence',
};

/** Require a usable check time before describing a result as current. */
function _validDate(value: string | null | undefined): value is string
{
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

/** Keep a link only if everything after its expected prefix is one valid record ID. */
function linkedRecordId(address: string, prefix: string): string | undefined
{
  if (!address.startsWith(prefix))
    return undefined;
  const identifier = address.slice(prefix.length);
  if (isRecordId(identifier))
    return identifier;
  return undefined;
}

/** Offer only recognised browser destinations for evidence returned by the server. */
export function overviewDestination(row: OverviewRow): string | undefined
{
  if (row.source === OverviewSourceName.People && row.href === peopleAddress)
    return row.href;
  if (row.source === OverviewSourceName.Providers) {
    const providerId = linkedRecordId(row.href, providerPrefix);
    if (providerId)
      return `/org/models?provider=${encodeURIComponent(providerId)}`;
  }
  if (row.source === OverviewSourceName.Integrations &&
      linkedRecordId(row.href, integrationPrefix))
    return row.href;
  if (row.source === OverviewSourceName.Spending) {
    const reference = linkedRecordId(row.href, spendingPrefix);
    if (reference)
      return `/org/spending?effect=${encodeURIComponent(reference)}`;
  }
  if ((row.source === OverviewSourceName.Memory || row.source === OverviewSourceName.Routines) &&
      row.href.startsWith(historyPrefix)) {
    const reference = row.href.slice(historyPrefix.length);
    if (/^[a-f0-9]{32}$/u.test(reference)) {
      return `/org/history?reference=${encodeURIComponent(reference)}`;
    }
  }
  return undefined;
}

/** Keep separate sources distinct even when two tasks share an ID. */
function _rowKey(row: OverviewRow): string
{
  return `${row.source}:${row.id}`;
}

/** Include only completed checks when computing the last check time. */
function _isCurrent(source: OverviewSource): boolean
{
  return source.status === OverviewSourceStatus.Current;
}

/** Identify the sources whose tasks may be missing. */
function _isUnavailable(source: OverviewSource): boolean
{
  return source.status === OverviewSourceStatus.Unavailable;
}

/** Use the time the source was checked independently of the event date. */
function _sourceTime(source: OverviewSource): string
{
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

  /** Keep the rows in server order across consecutive pages. */
  private readonly rowsValue = signal<OverviewRow[]>([]);

  /** Use the most recent source times even when adding a page. */
  private readonly sourcesValue = signal<OverviewSource[]>([]);

  /** Stop paging when the server returns no cursor. */
  private readonly nextValue = signal<string | null>(null);

  /** Keep the last successful load time for the stale notice. */
  private readonly loadedAtValue = signal<string | null>(null);

  /** Distinguish a failed refresh from a refusal that clears the page. */
  private readonly stateValue = signal<OverviewState>(OverviewState.Loading);

  /** Offer provider setup only if the viewer may open Models. */
  private readonly modelsVisible = signal(false);

  /** Allow only one read at a time, including an automatic restart. */
  private loading = false;

  /** Ignore any late result after a refusal or navigation. */
  private revoked = false;

  /** Invalidate replies from earlier reads when paging restarts. */
  private generation = 0;

  /** Expose tasks without allowing the view to replace them. */
  readonly rows = this.rowsValue.asReadonly();

  /** Show when each source was last checked. */
  readonly sources = this.sourcesValue.asReadonly();

  /** Offer another page only while a cursor is available. */
  readonly next = this.nextValue.asReadonly();

  /** Show how long ago the last confirmed list arrived. */
  readonly loadedAt = this.loadedAtValue.asReadonly();

  /** Tell the view when to offer Refresh or hide the list. */
  readonly state = this.stateValue.asReadonly();

  /** Name a source without revealing a person behind the task. */
  readonly sourceLabels = sourceLabels;

  /** Explain the priority of each task. */
  readonly priorityLabels = priorityLabels;

  /** Label the link beside each task. */
  readonly actionLabels = actionLabels;

  /** Resolve task references to known browser addresses. */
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
  readableTime(value: string | null): string
  {
    if (!_validDate(value))
      return 'Time not available';
    return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short',
      timeZone: 'UTC' }) + ' UTC';
  }

  /** Withhold an overall time when any source has yet to report a current result. */
  checkedAt(): string | null
  {
    const current = this.sources().filter(_isCurrent);
    if (current.length !== this.sources().length || current.length === 0)
      return null;
    return this.sourceCheckedAt();
  }

  /** Use the earliest valid date among current sources. */
  sourceCheckedAt(): string | null
  {
    const current = this.sources().filter(_isCurrent);
    const times = current.map(_sourceTime);
    if (times.length === 0 || !times.every(_validDate))
      return null;
    times.sort();
    return times[0] ?? null;
  }

  /** Show an empty task list as complete only after the last page and a successful check. */
  allClear(): boolean
  {
    return this.state() === OverviewState.Ready && this.rows().length === 0 &&
      this.next() === null && this.checkedAt() !== null && !this.needsProvider();
  }

  /** Offer provider setup only when current data and all visible pages support that conclusion. */
  needsProvider(): boolean
  {
    // A provider may be on a later page, even when its data is current.
    if (this.state() !== OverviewState.Ready || this.next() !== null || !this.modelsVisible())
      return false;
    for (const row of this.rows()) {
      if (row.source === OverviewSourceName.Providers)
        return false;
    }
    for (const source of this.sources()) {
      if (source.name === OverviewSourceName.Providers)
        return _isCurrent(source) && _validDate(source.checkedAt);
    }
    return false;
  }

  /** List sources the page could not check without hiding available results. */
  unavailableSources(): OverviewSource[]
  {
    return this.sources().filter(_isUnavailable);
  }

  /** Show dated evidence separately once its source is current. */
  readyRows(): OverviewRow[]
  {
    const ready: OverviewRow[] = [];
    for (const row of this.rows()) {
      if (row.priority === OverviewPriority.Ready && _validDate(row.eventAt) &&
          this.sourceIsCurrent(row)) {
        ready.push(row);
      }
    }
    return ready;
  }

  /** Preserve server order for tasks that still need attention. */
  taskRows(): OverviewRow[]
  {
    const tasks: OverviewRow[] = [];
    for (const row of this.rows()) {
      if (row.priority !== OverviewPriority.Ready)
        tasks.push(row);
    }
    return tasks;
  }

  /** Require a dated successful check from the same source as the row. */
  private sourceIsCurrent(row: OverviewRow): boolean
  {
    for (const source of this.sources()) {
      if (source.name === row.source) {
        return source.status === OverviewSourceStatus.Current && _validDate(source.checkedAt);
      }
    }
    return false;
  }

  /** Mark the outcome without relying on colour alone. */
  prioritySymbol(row: OverviewRow): string
  {
    if (row.priority === OverviewPriority.Unknown)
      return '?';
    if (row.priority === OverviewPriority.Ready)
      return '✓';
    return '•';
  }

  /** Name the task using its source and distinguish ready items from those needing attention. */
  rowTitle(row: OverviewRow): string
  {
    if (row.source === OverviewSourceName.People)
      return 'Invitation needs attention';
    if (row.source === OverviewSourceName.Providers) {
      const providerId = linkedRecordId(row.href, providerPrefix);
      return providerId ? `Model provider ${providerId} check` : 'Model provider check';
    }
    if (row.source === OverviewSourceName.Integrations) {
      if (row.priority === OverviewPriority.Ready)
        return 'Integration tools';
      return 'Integration tools need review';
    }
    if (row.source === OverviewSourceName.Routines && row.priority === OverviewPriority.Ready)
      return 'Routine run';
    if (row.source === OverviewSourceName.Spending)
      return 'Spending effect needs checking';
    if (row.source === OverviewSourceName.Memory)
      return 'Memory check needs attention';
    return `${sourceLabels[row.source]} needs attention`;
  }

  /** Avoid overlapping requests and stop after an access refusal. */
  async refresh(): Promise<void>
  {
    if (this.loading || this.revoked)
      return;
    await this.loadPage(undefined, false);
  }

  /** Follow the saved cursor only when the previous page has finished. */
  async more(): Promise<void>
  {
    const cursor = this.next();
    if (!cursor || this.loading || this.revoked)
      return;
    await this.loadPage(cursor, true);
  }

  /** Remove private rows and revoke the menu before late replies can restore them. */
  private clearAccess(): void
  {
    // Keep a refusal final, so a late successful reply cannot restore protected rows.
    this.revoked = true;
    this.generation += 1;
    this.rowsValue.set([]);
    this.sourcesValue.set([]);
    this.nextValue.set(null);
    this.loadedAtValue.set(null);
    this.stateValue.set(OverviewState.Access);
    this.controls.accessLost();
  }

  /**
   * Refresh navigation permissions with each page and avoid repeating tasks shared by adjacent
   * pages.
   */
  private acceptPage(page: OverviewReply, append: boolean): void
  {
    const pages = permittedOrganisationPages(page.viewer, page.capabilities);
    this.modelsVisible.set(pages.includes(OrganisationPage.Models));
    this.controls.navigationReady(pages);
    if (append) {
      const seen = new Set(this.rows().map(_rowKey));
      const unique: OverviewRow[] = [];
      for (const row of page.rows) {
        if (!seen.has(_rowKey(row)))
          unique.push(row);
      }
      this.rowsValue.set([...this.rows(), ...unique]);
    } else {
      this.rowsValue.set(page.rows);
    }
    this.sourcesValue.set(page.sources);
    this.nextValue.set(page.next);
    this.loadedAtValue.set(new Date().toISOString());
    this.stateValue.set(OverviewState.Ready);
  }

  /** Keep the last page and keyboard focus after an ordinary refresh failure. */
  private showStale(generation: number, refreshHadFocus: boolean): void
  {
    if (this.revoked || generation !== this.generation)
      return;
    this.stateValue.set(OverviewState.Stale);
    if (refreshHadFocus)
    {
      this.focusTimer = globalThis.setTimeout(this.controls.focusStaleRefresh, 0);
    }
  }

  /** Restart once on an invalid cursor and reject replies from an earlier read. */
  private async loadPage(cursor: string | undefined, append: boolean): Promise<void>
  {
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
      if (response.status === sessionRequiredStatus || response.status === accessRefusedStatus) {
        this.clearAccess();
        return;
      }
      if (response.status === invalidCursorStatus && cursor) {
        // A changed source invalidates the saved cursor. Restart once at page one.
        this.loading = false;
        this.nextValue.set(null);
        await this.loadPage(undefined, false);
        return;
      }
      if (!response.ok)
        throw new Error('Overview unavailable');
      const page = overviewReplySchema.parse(await response.json());
      if (this.revoked || generation !== this.generation)
        return;
      this.acceptPage(page, append);
    } catch {
      this.showStale(generation, refreshHadFocus);
    } finally {
      if (generation === this.generation)
        this.loading = false;
    }
  }
}
