import {
  ChangeDetectionStrategy, Component, input, output, viewChild,
  type ElementRef, type OnDestroy, type OnInit,
} from '@angular/core';
import type { AuditRecord, AuditRow } from '@opencrane/protocol';
import { AuditStore } from '../../../../../state/record/audit.store';

/** Show permitted evidence and manage keyboard focus while the detail dialog is open. */
@Component({
  selector: 'oc-audit',
  templateUrl: './audit.component.html',
  styleUrl: './audit.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuditComponent implements OnInit, OnDestroy
{
  /** Open action history for one conversation when its ID is supplied. */
  readonly conversationId = input<string>();
  /** Tell the parent when the list or its detail has been refused. */
  readonly accessLost = output<void>();
  /** Resolve only this page's detail dialog after Angular has rendered it. */
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('historyDetail');
  /** Return focus to the button that opened this particular detail. */
  private opener: HTMLButtonElement | undefined;
  /** Prevent a discarded detail from taking focus on the next page. */
  private focusTimer?: ReturnType<typeof globalThis.setTimeout>;
  /** Send changes to the surrounding menu and the current detail only. */
  private readonly controls = {
    conversationId: this.conversationId,
    accessLost: this.accessLost.emit.bind(this.accessLost),
    closed: this.closed.bind(this),
  };
  /** Keep the list tied to the lifetime of this visit. */
  protected readonly store = new AuditStore(this.controls);

  /** Pass the current address to the store before its first read. */
  ngOnInit(): void
  {
    this.store.start(globalThis.location.search);
  }

  /** Stop old focus and navigation requests once the page has gone. */
  ngOnDestroy(): void
  {
    this.store.close();
    this.closed(false);
  }

  /** Keep the member on the page while applying the reference. */
  protected filter(event: Event): void
  {
    event.preventDefault();
    this.store.search();
  }

  /** Keep the trigger for the duration of this selection. */
  protected openDetail(row: AuditRow, button: HTMLButtonElement): void
  {
    const show = this.showDetail.bind(this, button);
    void this.store.openDetail(row, show);
  }

  /** Wait for Angular to render the selected evidence before moving focus. */
  private showDetail(button: HTMLButtonElement): void
  {
    this.opener = button;
    globalThis.clearTimeout(this.focusTimer);
    this.focusTimer = globalThis.setTimeout(this.focusDetail.bind(this), 0);
  }

  /** Avoid returning focus to a row that no longer belongs to the list. */
  private closed(restoreFocus: boolean): void
  {
    globalThis.clearTimeout(this.focusTimer);
    if (restoreFocus)
      this.opener?.focus();
    this.opener = undefined;
  }

  /** Wait until the dialog exists before focusing the title of the selected record. */
  private focusDetail(): void {
    const dialog = this.dialog()?.nativeElement;
    if (!dialog || !this.store.detailId()) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('h2')?.focus();
  }

  /** Read the latest evidence without resending the command that created it. */
  protected checkStatus(row: AuditRow, button: HTMLButtonElement): void {
    if (this.conversationId()) {
      void this.store.load();
      return;
    }
    this.openDetail(row, button);
  }

  /** Show the settled amount in whole cents with the correct unit. */
  protected centsLabel(cents: number): string {
    const unit = cents === 1 ? 'cent' : 'cents';
    return `${cents} ${unit}`;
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
    if (this.store.state() !== 'ready' || this.store.detailState() === 'unavailable') return undefined;
    if (!record.taskHref) return undefined;
    if (record.type === 'memory.maintenance_recorded') return undefined;
    return record.taskHref;
  }
}
