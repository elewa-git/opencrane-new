/** @file Load the history list and the evidence behind one entry, and drop both if access ends. */
import { signal } from '@angular/core';
import {
  auditDetailSchema, auditResponseSchema,
} from '@opencrane/protocol-record-history';
import type { AuditRecord, AuditRow } from '@opencrane/protocol-record-history/types';
import { HistoryDays, LoadState, noFilter, type AuditControls } from './audit.types';

/** Compute a relative history window in UTC milliseconds. */
const millisecondsPerDay = 86_400_000;

/** Use the same refusal rules for list and detail reads. */
function _accessRefused(response: Response): boolean
{
  const signInRequired = 401;
  const permissionDenied = 403;
  return response.status === signInRequired || response.status === permissionDenied;
}

/** Identify a row by its audit ID, including when two events have the same date. */
function _rowId(row: AuditRow): string
{
  return row.id;
}

/** Page the selected evidence by event ID, independently of the list. */
function _eventId(record: AuditRecord): string
{
  return record.eventId;
}

/** Keep the list, filters and selected evidence together for this visit to history. */
export class AuditStore
{

  /** Connect the current list to its caller without keeping the dialog in state. */
  private readonly controls: AuditControls;

  /** Ignore older filter results after the member starts a new search. */
  private generation = 0;

  /** Discard detail replies after a new selection or a closed dialog. */
  private detailGeneration = 0;

  /** Keep a refusal final even if an earlier successful reply arrives later. */
  private revoked = false;

  /** Stop notifying the menu when navigation has replaced this visit. */
  private closed = false;

  /** Keep the latest checked rows in the order returned by the server. */
  private readonly rowsValue = signal<AuditRow[]>([]);

  /** Distinguish a stale list from a refusal. */
  private readonly stateValue = signal<LoadState>(LoadState.Loading);

  /** Keep the last successful read time when a refresh fails. */
  private readonly evidenceAtValue = signal<string | undefined>(undefined);

  /** Use the server position to ask for the next page of older changes. */
  private readonly nextBeforeValue = signal<number | undefined>(undefined);

  /** Accumulate the permitted observations for one change. */
  private readonly detailValue = signal<AuditRecord[]>([]);

  /** Check the selected ID again when a reply arrives. */
  private readonly detailIdValue = signal<string | undefined>(undefined);

  /** Keep the original decision beside any later evidence. */
  private readonly selectedRowValue = signal<AuditRow | undefined>(undefined);

  /** Page evidence separately from the list. */
  private readonly detailBeforeValue = signal<number | undefined>(undefined);

  /** Keep a failed evidence read separate from a successful list read. */
  private readonly detailStateValue = signal<LoadState>(LoadState.Loading);

  /** Display the permitted changes for this selection. */
  readonly rows = this.rowsValue.asReadonly();

  /** Show a refusal, a temporary failure or the current list. */
  readonly state = this.stateValue.asReadonly();

  /** Show when the current results were checked. */
  readonly evidenceAt = this.evidenceAtValue.asReadonly();

  /** Offer older entries only when another page is available. */
  readonly nextBefore = this.nextBeforeValue.asReadonly();

  /** Show supporting observations for this row. */
  readonly detail = this.detailValue.asReadonly();

  /** Show the dialog for the selected change only. */
  readonly detailId = this.detailIdValue.asReadonly();

  /** Show the selected decision and reported charge. */
  readonly selectedRow = this.selectedRowValue.asReadonly();

  /** Offer older evidence for the same selection. */
  readonly detailBefore = this.detailBeforeValue.asReadonly();

  /** Tell the member when the selected evidence may be stale. */
  readonly detailState = this.detailStateValue.asReadonly();

  /** Limit organisation changes to the selected family. */
  private readonly familyValue = signal<string>(noFilter);

  /** Narrow results by observed outcome, independently of the decision. */
  private readonly outcomeFilterValue = signal<string>(noFilter);

  /** Look back from the time of each organisation request. */
  private readonly dateRangeValue = signal<number>(HistoryDays.Week);

  /** Keep the search text until submitted or cleared. */
  private readonly referenceValue = signal('');

  /** Highlight the selected group of changes. */
  readonly family = this.familyValue.asReadonly();

  /** Show which outcome limits the list. */
  readonly outcomeFilter = this.outcomeFilterValue.asReadonly();

  /** Select the current history window in days. */
  readonly dateRange = this.dateRangeValue.asReadonly();

  /** Keep the search box in step with the current draft. */
  readonly reference = this.referenceValue.asReadonly();

  /** Use only the current screen's input and navigation actions. */
  constructor(controls: AuditControls)
  {
    this.controls = controls;
  }

  /** Use a supplied public reference only when opening organisation history. */
  start(search: string): void
  {
    const address = new URLSearchParams(search);
    const supplied = address.get('reference');
    if (!this.controls.conversationId() && supplied && /^[a-f0-9]{32}$/u.test(supplied)) {
      this.referenceValue.set(supplied);
    }
    void this.load();
  }


  /** Drop late replies when the member leaves this page, including late refusals. */
  close(): void
  {
    this.closed = true;
    this.revoked = true;
    this.generation += 1;
    this.detailGeneration += 1;
  }

  /** Keep the reference as a draft until the member submits the search. */
  setReference(reference: string): void
  {
    this.referenceValue.set(reference);
  }

  /** Start a new read when the member submits the search. */
  search(): void
  {
    this.startSelection();
  }

  /** Start a new list for the selected group of changes. */
  selectFamily(family: string): void
  {
    this.familyValue.set(family);
    this.startSelection();
  }

  /** Show only records with the selected outcome. */
  selectOutcome(outcome: string): void
  {
    this.outcomeFilterValue.set(outcome);
    this.startSelection();
  }

  /** Recalculate the cut-off date when the member changes the range. */
  selectDate(days: number): void
  {
    this.dateRangeValue.set(days);
    this.startSelection();
  }

  /** Remove the search and category filters but retain the current date range. */
  clearFilters(): void
  {
    this.familyValue.set(noFilter);
    this.outcomeFilterValue.set(noFilter);
    this.referenceValue.set('');
    this.startSelection();
  }

  /** Discard the current page and detail before applying new filters. */
  private startSelection(): void
  {
    this.rowsValue.set([]);
    this.nextBeforeValue.set(undefined);
    this.closeDetail(false);
    void this.load();
  }

  /** Keep newer results when replies arrive out of order and clear private records on refusal. */
  async load(before?: number): Promise<void>
  {
    if (this.revoked)
      return;
    const generation = ++this.generation;
    if (!this.rows().length)
      this.stateValue.set(LoadState.Loading);
    const query = this.listQuery(before);
    const conversation = this.controls.conversationId();
    const path = conversation
      ? `/api/conversations/${encodeURIComponent(conversation)}/history`
      : '/api/org/history';
    try {
      const response = await fetch(`${path}?${query.toString()}`);
      if (this.closed)
        return;
      if (_accessRefused(response)) {
        this.loseAccess();
        return;
      }
      if (!response.ok)
        throw new Error('History unavailable');
      const result = auditResponseSchema.parse(await response.json());
      if (generation !== this.generation || this.revoked)
        return;
      const prior = before === undefined ? [] : this.rows();
      const seen = new Set(prior.map(_rowId));

      /** Avoid listing a change twice when adjacent pages overlap. */
      function isNewRow(row: AuditRow): boolean
      {
        return !seen.has(row.id);
      }

      const newRows = result.rows.filter(isNewRow);
      this.rowsValue.set([...prior, ...newRows]);
      this.nextBeforeValue.set(result.nextBefore);
      this.evidenceAtValue.set(new Date().toISOString());
      this.stateValue.set(LoadState.Ready);
    } catch {
      if (generation === this.generation && !this.revoked)
        this.stateValue.set(LoadState.Unavailable);
    }
  }

  /** Use the date range for organisation history and page older records by position. */
  private listQuery(before?: number): URLSearchParams
  {
    const query = new URLSearchParams();
    const fields = { reference: this.reference(), family: this.family(),
      outcome: this.outcomeFilter() };
    for (const [key, value] of Object.entries(fields)) {
      if (value.trim())
        query.set(key, value.trim());
    }
    if (this.dateRange() > 0 && !this.controls.conversationId()) {
      const from = new Date(Date.now() - this.dateRange() * millisecondsPerDay);
      query.set('from', from.toISOString());
    }
    if (before !== undefined)
      query.set('before', String(before));
    return query;
  }

  /** Open the dialog only for a selected row in the organisation list. */
  async openDetail(row: AuditRow, show: () => void): Promise<void>
  {
    if (this.controls.conversationId() || this.revoked)
      return;
    this.selectedRowValue.set(row);
    this.detailIdValue.set(row.id);
    this.detailValue.set([]);
    this.detailBeforeValue.set(undefined);
    show();
    await this.loadDetail(row.id);
  }

  /** Page evidence only into the selected record and keep earlier details on failure. */
  async loadDetail(id: string, before?: number): Promise<void>
  {
    if (this.revoked)
      return;
    const generation = ++this.detailGeneration;
    this.detailStateValue.set(LoadState.Loading);
    const suffix = before === undefined ? '' : `?before=${before}`;
    try {
      const response = await fetch(`/api/org/history/${encodeURIComponent(id)}${suffix}`);
      if (this.closed)
        return;
      if (_accessRefused(response)) {
        this.loseAccess();
        return;
      }
      if (!response.ok)
        throw new Error('Detail unavailable');
      const result = auditDetailSchema.parse(await response.json());
      if (generation !== this.detailGeneration || this.revoked || this.detailId() !== id)
        return;
      const prior = before === undefined ? [] : this.detail();
      const seen = new Set(prior.map(_eventId));

      /** Keep all earlier evidence and append only events from the new page. */
      function isNewRecord(record: AuditRecord): boolean
      {
        return !seen.has(record.eventId);
      }

      const newRecords = result.records.filter(isNewRecord);
      this.detailValue.set([...prior, ...newRecords]);
      this.detailBeforeValue.set(result.nextBefore);
      this.detailStateValue.set(LoadState.Ready);
    } catch {
      if (generation === this.detailGeneration && !this.revoked) {
        this.detailStateValue.set(LoadState.Unavailable);
      }
    }
  }

  /** Forget the current evidence and return focus only if the selection is still present. */
  closeDetail(restoreFocus = true): void
  {
    this.detailGeneration++;
    this.detailIdValue.set(undefined);
    this.selectedRowValue.set(undefined);
    this.detailValue.set([]);
    this.detailBeforeValue.set(undefined);
    this.controls.closed(restoreFocus);
  }

  /** Clear both views and invalidate all pending reads before notifying the menu. */
  private loseAccess(): void
  {
    this.revoked = true;
    this.generation++;
    this.detailGeneration++;
    this.rowsValue.set([]);
    this.nextBeforeValue.set(undefined);
    this.evidenceAtValue.set(undefined);
    this.closeDetail(false);
    this.stateValue.set(LoadState.Access);
    this.controls.accessLost();
  }
}
