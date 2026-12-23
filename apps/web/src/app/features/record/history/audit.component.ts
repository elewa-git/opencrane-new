import { ChangeDetectionStrategy, Component, input, output, signal, type OnInit } from '@angular/core';
import { auditDetailSchema, auditResponseSchema, type AuditRecord, type AuditRow }
  from '@opencrane/protocol';

type LoadState = 'loading' | 'ready' | 'unavailable' | 'access';

@Component({
  selector: 'oc-audit',
  templateUrl: './audit.component.html',
  styleUrl: './audit.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuditScreen implements OnInit {
  readonly conversationId = input<string>();
  readonly accessLost = output<void>();
  protected readonly rows = signal<AuditRow[]>([]);
  protected readonly state = signal<LoadState>('loading');
  protected readonly evidenceAt = signal<string | undefined>(undefined);
  protected readonly nextBefore = signal<number | undefined>(undefined);
  protected readonly detail = signal<AuditRecord[]>([]);
  protected readonly detailId = signal<string | undefined>(undefined);
  protected readonly selectedRow = signal<AuditRow | undefined>(undefined);
  protected readonly detailBefore = signal<number | undefined>(undefined);
  protected readonly detailState = signal<LoadState>('loading');
  protected family = '';
  protected outcomeFilter = '';
  protected dateRange = 7;
  protected reference = '';
  private generation = 0;
  private detailGeneration = 0;
  private opener: HTMLButtonElement | undefined;
  private revoked = false;

  /** Use a supplied public reference only when opening organisation history. */
  ngOnInit(): void {
    const address = new URLSearchParams(globalThis.location.search);
    const supplied = address.get('reference');
    if (!this.conversationId() && supplied && /^[a-f0-9]{32}$/u.test(supplied)) {
      this.reference = supplied;
    }
    void this.load();
  }

  /** Submit the search without navigating away from the member’s filters. */
  protected filter(event: Event): void {
    event.preventDefault();
    this.startSelection();
  }

  /** Start a new list for the selected group of changes. */
  protected selectFamily(family: string): void {
    this.family = family;
    this.startSelection();
  }

  /** Show only records with the selected outcome. */
  protected selectOutcome(outcome: string): void {
    this.outcomeFilter = outcome;
    this.startSelection();
  }

  /** Recalculate the cut-off date when the member changes the range. */
  protected selectDate(days: number): void {
    this.dateRange = days;
    this.startSelection();
  }

  /** Remove the search and category filters but retain the current date range. */
  protected clearFilters(): void {
    this.family = '';
    this.outcomeFilter = '';
    this.reference = '';
    this.startSelection();
  }

  /** Discard the current page and detail before applying new filters. */
  private startSelection(): void {
    this.rows.set([]);
    this.nextBefore.set(undefined);
    this.closeDetail(false);
    void this.load();
  }

  /** Keep newer results when replies arrive out of order and clear private records on refusal. */
  protected async load(before?: number): Promise<void> {
    if (this.revoked) return;
    const generation = ++this.generation;
    if (!this.rows().length) this.state.set('loading');
    const query = this.listQuery(before);
    const conversation = this.conversationId();
    const path = conversation
      ? `/api/conversations/${encodeURIComponent(conversation)}/history`
      : '/api/org/history';
    try {
      const response = await fetch(`${path}?${query.toString()}`);
      if (response.status === 401 || response.status === 403) {
        this.loseAccess();
        return;
      }
      if (!response.ok) throw new Error('History unavailable');
      const raw: unknown = await response.json();
      const result = auditResponseSchema.parse(raw);
      if (generation !== this.generation || this.revoked) return;
      const prior = before === undefined ? [] : this.rows();
      const seen = new Set(prior.map(row => row.id));
      const newRows = result.rows.filter(row => !seen.has(row.id));
      this.rows.set([...prior, ...newRows]);
      this.nextBefore.set(result.nextBefore);
      this.evidenceAt.set(new Date().toISOString());
      this.state.set('ready');
    } catch {
      if (generation === this.generation && !this.revoked) this.state.set('unavailable');
    }
  }

  /** Use the date range for organisation history and page older records by position. */
  private listQuery(before?: number): URLSearchParams {
    const query = new URLSearchParams();
    const fields = { reference: this.reference, family: this.family,
      outcome: this.outcomeFilter };
    for (const [key, value] of Object.entries(fields)) {
      if (value.trim()) query.set(key, value.trim());
    }
    if (this.dateRange > 0 && !this.conversationId()) {
      const from = new Date(Date.now() - this.dateRange * 86_400_000);
      query.set('from', from.toISOString());
    }
    if (before !== undefined) query.set('before', String(before));
    return query;
  }

  /** Keep the selected organisation row and the button to return to when closing. */
  protected async openDetail(row: AuditRow, button: HTMLButtonElement): Promise<void> {
    if (this.conversationId() || this.revoked) return;
    this.opener = button;
    this.selectedRow.set(row);
    this.detailId.set(row.id);
    this.detail.set([]);
    this.detailBefore.set(undefined);
    setTimeout(this.focusDetail.bind(this), 0);
    await this.loadDetail(row.id);
  }

  /** Wait until the dialog exists before focusing the title of the selected record. */
  private focusDetail(): void {
    const dialog = document.querySelector<HTMLDialogElement>('.history-detail');
    if (!dialog || !this.detailId()) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('h2')?.focus();
  }

  /** Read the latest evidence without resending the command that created it. */
  protected checkStatus(row: AuditRow, button: HTMLButtonElement): void {
    if (this.conversationId()) {
      void this.load();
      return;
    }
    void this.openDetail(row, button);
  }

  /** Page evidence only into the selected record and keep earlier details on failure. */
  protected async loadDetail(id: string, before?: number): Promise<void> {
    const generation = ++this.detailGeneration;
    this.detailState.set('loading');
    const suffix = before === undefined ? '' : `?before=${before}`;
    try {
      const response = await fetch(`/api/org/history/${encodeURIComponent(id)}${suffix}`);
      if (response.status === 401 || response.status === 403) {
        this.loseAccess();
        return;
      }
      if (!response.ok) throw new Error('Detail unavailable');
      const raw: unknown = await response.json();
      const result = auditDetailSchema.parse(raw);
      if (generation !== this.detailGeneration || this.revoked || this.detailId() !== id) return;
      const prior = before === undefined ? [] : this.detail();
      const seen = new Set(prior.map(record => record.eventId));
      const newRecords = result.records.filter(record => !seen.has(record.eventId));
      this.detail.set([...prior, ...newRecords]);
      this.detailBefore.set(result.nextBefore);
      this.detailState.set('ready');
    } catch {
      if (generation === this.detailGeneration && !this.revoked) {
        this.detailState.set('unavailable');
      }
    }
  }

  /** Show the settled amount in whole cents with the correct unit. */
  protected centsLabel(cents: number): string {
    const unit = cents === 1 ? 'cent' : 'cents';
    return `${cents} ${unit}`;
  }

  /** Forget the current evidence and return focus only if the selection is still present. */
  protected closeDetail(restoreFocus = true): void {
    this.detailGeneration++;
    this.detailId.set(undefined);
    this.selectedRow.set(undefined);
    this.detail.set([]);
    this.detailBefore.set(undefined);
    if (restoreFocus) this.opener?.focus();
    this.opener = undefined;
  }

  /** Clear both views and invalidate all pending reads before notifying the menu. */
  private loseAccess(): void {
    this.revoked = true;
    this.generation++;
    this.detailGeneration++;
    this.rows.set([]);
    this.nextBefore.set(undefined);
    this.evidenceAt.set(undefined);
    this.closeDetail(false);
    this.state.set('access');
    this.accessLost.emit();
  }

  /** Explain what was observed separately from what was approved. */
  protected outcome(row: AuditRow): string {
    if (row.outcome === 'unknown') return 'Outcome unknown';
    if (row.outcome === 'not_dispatched') return 'Not dispatched';
    if (row.outcome === 'recorded') return 'Change recorded';
    return row.outcome === 'success' ? 'Confirmed' : 'Failed';
  }

  /** Name the saved change using only the details returned by the server. */
  protected title(row: AuditRow): string {
    const record = row.records[0];
    if (record?.type.startsWith('routine.') && record.routineState) {
      return this.routineStateTitle(record.routineState);
    }
    if (record?.operation) return this.membershipTitle(record.operation);
    if (record?.publicationKind) {
      const kind = record.publicationKind === 'interim' ? 'Interim' : 'Final';
      return `${kind} publication`;
    }
    if (record?.delegationAccess) return 'Delegation outcome';
    if (record?.maintenanceAction) return 'Memory maintenance · content restricted';
    return this.activityTitle(record, row.outcome);
  }

  /** Distinguish an unknown external result from a recorded decision. */
  private activityTitle(record: AuditRecord | undefined, outcome: AuditRow['outcome']): string {
    if (record?.type.startsWith('effect.')) {
      if (outcome === 'unknown') return 'External effect · outcome unknown';
      return 'External effect recorded';
    }
    if (record?.type.startsWith('decision.')) return 'Decision recorded';
    return 'Organisation change';
  }

  /** Mark the category of an event without showing its internal name. */
  protected familyIcon(record?: AuditRecord): string {
    if (!record) return '•';
    const family = record.type.split('.')[0];
    if (family === 'member') return '👤';
    if (family === 'tool') return '⚙';
    if (family === 'effect' || family === 'budget') return '€';
    if (family === 'memory') return '◈';
    if (family === 'agent') return '◷';
    if (family === 'routine') return '◷';
    if (family === 'conversation' || family === 'delegation') return '↗';
    return '•';
  }

  /** Describe the role or ownership change without revealing an identifier. */
  private membershipTitle(operation: NonNullable<AuditRecord['operation']>): string {
    if (operation === 'appointment') return 'Owner appointed';
    if (operation === 'ownership_confirmation') return 'Ownership confirmed';
    if (operation === 'step_down') return 'Owner stepped down';
    if (operation === 'role_change') return 'Member role changed';
    return 'Membership changed';
  }

  /** Name the saved stage without showing the instructions for a routine. */
  private routineStateTitle(state: NonNullable<AuditRecord['routineState']>): string {
    if (state === 'due') return 'Routine due';
    if (state === 'skipped') return 'Routine skipped';
    if (state === 'missed') return 'Routine occurrences missed';
    if (state === 'admitted') return 'Routine run admitted';
    if (state === 'prepared') return 'Routine send prepared';
    if (state === 'stop_requested') return 'Routine Stop requested';
    if (state === 'send_uncertain') return 'Routine send outcome unknown';
    return 'Routine finished';
  }

  /** Distinguish the steps leading to a routine result in the evidence list. */
  private routineEventTitle(type: string): string | undefined {
    if (type === 'routine.due') return 'Routine became due';
    if (type === 'routine.occurrence_skipped') return 'Routine skipped';
    if (type === 'routine.occurrences_missed') return 'Routine occurrences missed';
    if (type === 'routine.run_activation_admitted') return 'Routine run admitted';
    if (type === 'routine.run_send_authorised') return 'Routine send prepared';
    if (type === 'routine.run_stop_requested') return 'Routine Stop requested';
    if (type === 'routine.run_send_release_authorised') {
      return 'Routine send outcome unknown';
    }
    if (type === 'routine.run_finished') return 'Routine finished';
    return undefined;
  }

  /** Describe the evidence without exposing private memory or chat content. */
  protected recordTitle(record: AuditRecord): string {
    const routineTitle = this.routineEventTitle(record.type);
    if (routineTitle) return routineTitle;
    if (record.operation === 'appointment') return 'Ownership appointment';
    if (record.publicationKind) return 'Child result published';
    if (record.delegationAccess) return 'Delegated work';
    if (record.maintenanceAction) return 'Memory work · content restricted';
    return 'Saved observation';
  }

  /** Show the time of the change in UTC on the compact list. */
  protected shortDate(value?: string): string {
    if (!value) return 'Time unavailable';
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
    }).format(new Date(value));
  }

  /** Include the year and time zone when showing the complete record. */
  protected fullDate(value?: string): string {
    if (!value) return 'Time unavailable';
    return `${new Intl.DateTimeFormat('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(value))} UTC`;
  }

  /** Show only a short public change reference and hide internal identifiers. */
  protected changeReference(value: string): string | undefined {
    if (!/^chg_[A-Za-z0-9]{4,}$/u.test(value)) return undefined;
    if (value.length <= 16) return value;
    return `${value.slice(0, 12)}…`;
  }

  /** Distinguish a recorded decision from the absence of a separate decision. */
  protected decisionLabel(decision?: AuditRow['decision']): string {
    if (decision === 'allow') return 'Approved';
    if (decision === 'deny') return 'Denied';
    if (decision === 'ask') return 'Needs approval';
    return 'No separate decision recorded';
  }

  /** Confirm an owner only when both membership and access are current. */
  protected observationLabel(record: AuditRecord): string {
    if (record.status === 'unknown') return 'Outcome unknown';
    if (record.status === 'error') return 'Failed';
    if (record.progress?.readModel === 'applying' || record.progress?.iam === 'applying') {
      return 'Still applying';
    }
    if (record.operation === 'appointment' && record.newRole === 'owner' &&
        record.progress?.readModel === 'current' && record.progress.iam === 'current') {
      return 'Owner role current in content and access';
    }
    if (record.status === 'recorded') return 'Change recorded';
    return record.status;
  }

  /** Describe the affected group without exposing its private data. */
  protected affectedScope(record: AuditRecord): string {
    if (record.operation) {
      if (record.newRole === 'owner') return 'Organisation owners';
      return 'Organisation members';
    }
    if (record.publicationKind) return 'Permitted parent chat';
    if (record.delegationAccess) return 'Delegated work';
    if (record.maintenanceAction) return 'Personal memory · content restricted';
    return 'Organisation activity';
  }

  /** Call a person verified only when the record confirms their identity. */
  protected actorLabel(record: AuditRecord): string {
    if (record.actor?.kind === 'person' && record.source === 'authoritative') {
      return 'Verified person';
    }
    if (record.actor?.kind === 'system') return 'System';
    if (record.actor?.kind === 'agent') return 'Assistant';
    return 'Actor not verified';
  }

  /** Show only a supplied task link on a current list with available evidence. */
  protected safeLink(record: AuditRecord): string | undefined {
    if (this.state() !== 'ready' || this.detailState() === 'unavailable') return undefined;
    if (!record.taskHref) return undefined;
    if (record.type === 'memory.maintenance_recorded') return undefined;
    return record.taskHref;
  }
}
