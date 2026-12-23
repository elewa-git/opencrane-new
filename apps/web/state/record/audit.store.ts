import { signal } from '@angular/core';
import {
  auditDetailSchema, auditResponseSchema, type AuditRecord, type AuditRow,
} from '@opencrane/protocol';
import type { AuditControls, LoadState } from './audit.types';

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
  private readonly rowsValue = signal<AuditRow[]>([]);
  private readonly stateValue = signal<LoadState>('loading');
  private readonly evidenceAtValue = signal<string | undefined>(undefined);
  private readonly nextBeforeValue = signal<number | undefined>(undefined);
  private readonly detailValue = signal<AuditRecord[]>([]);
  private readonly detailIdValue = signal<string | undefined>(undefined);
  private readonly selectedRowValue = signal<AuditRow | undefined>(undefined);
  private readonly detailBeforeValue = signal<number | undefined>(undefined);
  private readonly detailStateValue = signal<LoadState>('loading');

  readonly rows = this.rowsValue.asReadonly();
  readonly state = this.stateValue.asReadonly();
  readonly evidenceAt = this.evidenceAtValue.asReadonly();
  readonly nextBefore = this.nextBeforeValue.asReadonly();
  readonly detail = this.detailValue.asReadonly();
  readonly detailId = this.detailIdValue.asReadonly();
  readonly selectedRow = this.selectedRowValue.asReadonly();
  readonly detailBefore = this.detailBeforeValue.asReadonly();
  readonly detailState = this.detailStateValue.asReadonly();
  private readonly familyValue = signal('');
  private readonly outcomeFilterValue = signal('');
  private readonly dateRangeValue = signal(7);
  private readonly referenceValue = signal('');
  readonly family = this.familyValue.asReadonly();
  readonly outcomeFilter = this.outcomeFilterValue.asReadonly();
  readonly dateRange = this.dateRangeValue.asReadonly();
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
  selectFamily(family: string): void {
    this.familyValue.set(family);
    this.startSelection();
  }

  /** Show only records with the selected outcome. */
  selectOutcome(outcome: string): void {
    this.outcomeFilterValue.set(outcome);
    this.startSelection();
  }

  /** Recalculate the cut-off date when the member changes the range. */
  selectDate(days: number): void {
    this.dateRangeValue.set(days);
    this.startSelection();
  }

  /** Remove the search and category filters but retain the current date range. */
  clearFilters(): void {
    this.familyValue.set('');
    this.outcomeFilterValue.set('');
    this.referenceValue.set('');
    this.startSelection();
  }

  /** Discard the current page and detail before applying new filters. */
  private startSelection(): void {
    this.rowsValue.set([]);
    this.nextBeforeValue.set(undefined);
    this.closeDetail(false);
    void this.load();
  }

  /** Keep newer results when replies arrive out of order and clear private records on refusal. */
  async load(before?: number): Promise<void> {
    if (this.revoked) return;
    const generation = ++this.generation;
    if (!this.rows().length) this.stateValue.set('loading');
    const query = this.listQuery(before);
    const conversation = this.controls.conversationId();
    const path = conversation
      ? `/api/conversations/${encodeURIComponent(conversation)}/history`
      : '/api/org/history';
    try {
      const response = await fetch(`${path}?${query.toString()}`);
      if (this.closed)
        return;
      if (response.status === 401 || response.status === 403) {
        this.loseAccess();
        return;
      }
      if (!response.ok) throw new Error('History unavailable');
      const result = auditResponseSchema.parse(await response.json());
      if (generation !== this.generation || this.revoked) return;
      const prior = before === undefined ? [] : this.rows();
      const seen = new Set(prior.map(row => row.id));
      const newRows = result.rows.filter(row => !seen.has(row.id));
      this.rowsValue.set([...prior, ...newRows]);
      this.nextBeforeValue.set(result.nextBefore);
      this.evidenceAtValue.set(new Date().toISOString());
      this.stateValue.set('ready');
    } catch {
      if (generation === this.generation && !this.revoked) this.stateValue.set('unavailable');
    }
  }

  /** Use the date range for organisation history and page older records by position. */
  private listQuery(before?: number): URLSearchParams {
    const query = new URLSearchParams();
    const fields = { reference: this.reference(), family: this.family(),
      outcome: this.outcomeFilter() };
    for (const [key, value] of Object.entries(fields)) {
      if (value.trim()) query.set(key, value.trim());
    }
    if (this.dateRange() > 0 && !this.controls.conversationId()) {
      const from = new Date(Date.now() - this.dateRange() * 86_400_000);
      query.set('from', from.toISOString());
    }
    if (before !== undefined) query.set('before', String(before));
    return query;
  }

  /** Open the dialog only for a selected row in the organisation list. */
  async openDetail(row: AuditRow, show: () => void): Promise<void> {
    if (this.controls.conversationId() || this.revoked) return;
    this.selectedRowValue.set(row);
    this.detailIdValue.set(row.id);
    this.detailValue.set([]);
    this.detailBeforeValue.set(undefined);
    show();
    await this.loadDetail(row.id);
  }

  /** Page evidence only into the selected record and keep earlier details on failure. */
  async loadDetail(id: string, before?: number): Promise<void> {
    if (this.revoked)
      return;
    const generation = ++this.detailGeneration;
    this.detailStateValue.set('loading');
    const suffix = before === undefined ? '' : `?before=${before}`;
    try {
      const response = await fetch(`/api/org/history/${encodeURIComponent(id)}${suffix}`);
      if (this.closed)
        return;
      if (response.status === 401 || response.status === 403) {
        this.loseAccess();
        return;
      }
      if (!response.ok) throw new Error('Detail unavailable');
      const result = auditDetailSchema.parse(await response.json());
      if (generation !== this.detailGeneration || this.revoked || this.detailId() !== id) return;
      const prior = before === undefined ? [] : this.detail();
      const seen = new Set(prior.map(record => record.eventId));
      const newRecords = result.records.filter(record => !seen.has(record.eventId));
      this.detailValue.set([...prior, ...newRecords]);
      this.detailBeforeValue.set(result.nextBefore);
      this.detailStateValue.set('ready');
    } catch {
      if (generation === this.detailGeneration && !this.revoked) {
        this.detailStateValue.set('unavailable');
      }
    }
  }

  /** Forget the current evidence and return focus only if the selection is still present. */
  closeDetail(restoreFocus = true): void {
    this.detailGeneration++;
    this.detailIdValue.set(undefined);
    this.selectedRowValue.set(undefined);
    this.detailValue.set([]);
    this.detailBeforeValue.set(undefined);
    this.controls.closed(restoreFocus);
  }

  /** Clear both views and invalidate all pending reads before notifying the menu. */
  private loseAccess(): void {
    this.revoked = true;
    this.generation++;
    this.detailGeneration++;
    this.rowsValue.set([]);
    this.nextBeforeValue.set(undefined);
    this.evidenceAtValue.set(undefined);
    this.closeDetail(false);
    this.stateValue.set('access');
    this.controls.accessLost();
  }
}
