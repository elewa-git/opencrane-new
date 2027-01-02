/** @file Recover conditional writes for one silo before accepting another spending change. */
import { sameCommand, type StoredEvent } from '@opencrane/event-store/contract';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { AppendOutcome, AppendResult } from '@opencrane/event-store/models/append-result';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { type Clock, systemClock } from '@opencrane/event-store-nats-connection/clock';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

// Keep the saved admission with this error. Preserve the error type for access refusals.
const refusedAdmissions = new WeakMap<Error, EventEnvelope>();

/**
 * Keep a newly saved dispatch with its access error so callers can account for the permission
 * after a failed final check.
 */
function retainRefusedAdmission(error: unknown, event: EventEnvelope, consumed: boolean) {
  if (consumed || event.type !== 'budget.call_dispatch_admitted') return;
  if (error instanceof Error) refusedAdmissions.set(error, event);
}

/**
 * Hand the saved dispatch to the error handler once, then remove the association to prevent a
 * second recovery.
 */
export function takeRefusedAdmission(error: unknown) {
  if (!(error instanceof Error)) return undefined;
  const admission = refusedAdmissions.get(error);
  refusedAdmissions.delete(error);
  return admission;
}

/** Serialise budget appends and reconcile an unconfirmed write before proceeding. */
export class BudgetWriter {
  /** Track the latest budget stream position applied by this writer. */
  sequence = 0;
  private ownershipLost = false;
  private pending: { event: EventEnvelope; expectedSequence: number;
    possiblyPublished: boolean } | undefined;
  private readonly store: EventStore;
  private readonly silo: string;
  private readonly apply: (row: StoredEvent) => void;
  /**
   * Bind this writer to one installation and the function that applies its saved budget changes.
   */
  constructor(store: EventStore, silo: string, apply: (row: StoredEvent) => void) {
    this.store = store;
    this.silo = silo;
    this.apply = apply;
  }

  /**
   * Tell callers whether the writer can accept work, needs to recover a write or has lost
   * ownership.
   */
  get status() {
    if (this.ownershipLost) {
      return 'ownership-lost';
    }
    if (this.pending) {
      return 'recovering';
    }
    return 'ready';
  }

  /**
   * Apply a saved change once. Advance the position only after success so a failed update can be
   * retried.
   */
  accept(row: StoredEvent) {
    if (row.sequence <= this.sequence) {
      return;
    }
    this.apply(row);
    // Advance only after application succeeds. Failed application must be retried from this row.
    this.sequence = row.sequence;
  }

  /**
   * Stop writing if recovery finds another writer’s change. Enabling managed calls is a separate
   * permitted update.
   */
  private reconcile(row: StoredEvent) {
    if (row.event.silo !== this.silo || row.event.subject !== `budget-${this.silo}`) {
      throw new Error('Budget recovery mismatch');
    }
    const own = this.pending && sameCommand(row.event, this.pending.event);
    if (!own && row.event.type !== 'provider.managed_calls_enabled') {
      this.ownershipLost = true;
      throw new Error('Budget writer lost its fence');
    }
    this.accept(row);
  }

  /**
   * Read past the last applied position to resolve a pending write before accepting another
   * command.
   */
  async recover(deadline: number) {
    if (this.ownershipLost) {
      throw new Error('Budget writer unavailable');
    }
    if (!this.pending) {
      return;
    }
    for await (const row of this.store.readStream(`budget-${this.silo}`, this.sequence + 1, deadline)) {
      this.reconcile(row);
    }
    this.finishRecovery(deadline);
  }

  /**
   * Keep the writer unavailable if the deadline passed or the log cannot yet rule out a write
   * still in transit.
   */
  private finishRecovery(deadline: number) {
    if (this.store.clock.now() >= deadline) {
      throw new Error('Budget writer unavailable');
    }
    // An empty snapshot cannot rule out a publish still travelling to NATS.
    if (this.pending?.possiblyPublished && this.sequence === this.pending.expectedSequence) {
      throw new Error('Budget writer unavailable');
    }
    this.pending = undefined;
  }

  /**
   * Keep the command available for recovery before sending it. Resolve conflicts and recheck
   * access before retrying.
   */
  async append(event: EventEnvelope, deadline: number, validate: () => void,
    checkAccess?: () => Promise<void>) {
    for (;;) {
      validate();
      if (this.store.clock.now() >= deadline) {
        throw new Error('Budget append unavailable');
      }
      const command: AppendCommand = {
        event,
        expectedSequence: this.sequence,
        historyChecked: true,
        deadline,
        ...(checkAccess ? { checkAccess } : {}),
      };
      this.pending = { event, expectedSequence: this.sequence, possiblyPublished: true };
      // Keep the command before entering storage: an exception cannot prove it was not sent.
      const result = await this.store.append(command);
      const outcome = result.outcome;
      if (result.status === 'appended') {
        await this.complete(event, result, deadline, checkAccess);
        return;
      }
      this.refuse(result);
      if (outcome?.kind === 'conditional_rejection_changed' ||
          outcome?.kind === 'conditional_rejection_unchanged') {
        for (const row of outcome.rows) {
          this.reconcile(row);
        }
        this.finishRecovery(deadline);
      } else {
        await this.recover(deadline);
      }
      if (!checkAccess && this.sequence === command.expectedSequence) {
        throw new Error('Budget append contention');
      }
      await checkAccess?.();
    }
  }

  /**
   * Report a rejected or unavailable write while retaining any uncertainty about whether the
   * command reached the log.
   */
  private refuse(result: Exclude<AppendResult, { status: 'appended' }>) {
    const outcome = result.outcome;
    this.retainEvidence(outcome);
    if (result.status === 'rejected') {
      if (!outcome || !this.pending?.possiblyPublished) {
        this.pending = undefined;
      }
      throw new Error(`Budget append rejected: ${result.reason}`);
    }
    if (result.status === 'unavailable') {
      if (outcome?.kind === 'transport_failure' && !outcome.possiblyPublished) {
        this.pending = undefined;
      }
      throw new Error('Budget append unavailable');
    }
  }

  /**
   * Remember whether the failed attempt might have reached storage so recovery knows when an
   * empty read is inconclusive.
   */
  private retainEvidence(outcome: AppendOutcome | undefined) {
    if (!outcome || !this.pending) {
      return;
    }
    switch (outcome.kind) {
      case 'appended':
      case 'duplicate_saved':
        return;
      case 'conditional_rejection_unchanged':
      case 'conditional_rejection_changed':
      case 'conditional_rejection_unknown':
      case 'transport_failure':
      case 'rejected':
        this.pending.possiblyPublished = outcome.possiblyPublished;
    }
  }

  /**
   * Match the saved receipt to this command and apply it before the final access check. Never
   * grant a second send for a consumed dispatch.
   */
  private async complete(event: EventEnvelope,
    result: Extract<AppendResult, { status: 'appended' }>, deadline: number,
    checkAccess?: () => Promise<void>) {
    let saved = { sequence: result.sequence, event };
    if (result.outcome?.kind === 'duplicate_saved') {
      saved = result.outcome.saved;
    }
    if (!result.outcome) {
      saved = await this.store.readEvent(result.sequence, deadline);
    }
    if (!sameCommand(saved.event, event)) {
      throw new Error('Budget receipt mismatch');
    }
    const consumed = saved.sequence <= this.sequence;
    if (!consumed && result.outcome?.kind === 'duplicate_saved') {
      // Read intervening writes before advancing, so another writer cannot hide behind a duplicate.
      await this.recover(deadline);
    }
    this.accept(saved);
    this.pending = undefined;
    if (consumed && event.type === 'budget.call_dispatch_admitted') {
      throw new Error('Dispatch already admitted');
    }
    try {
      await checkAccess?.();
      if (this.store.clock.now() >= deadline) {
        throw new Error('Budget append unavailable');
      }
    } catch (error) {
      retainRefusedAdmission(error, saved.event, consumed);
      throw error;
    }
  }
}

/** Use the caller’s time source to limit the wait for a write. */
export interface BudgetDeadlineOptions {
  /** Measure time on the same clock as the deadline. */
  clock: Clock;
}

/**
 * Limit how long a caller waits without cancelling the underlying write, which may still reach
 * the log.
 */
export async function withinBudgetDeadline<Value>(work: Promise<Value>, deadline: number,
  { clock = systemClock }: Partial<BudgetDeadlineOptions> = {}) {
  const expired = Promise.withResolvers<never>();
  /** Reject the waiting caller when the budget deadline expires. */
  function refuse() {
    expired.reject(new Error('Budget append unavailable'));
  }
  const timer = new AbortController();
  /** Ignore the cancelled timer when the work finishes first so its result stands. */
  function cancelled() {}
  const waiting = clock.sleep(Math.max(0, deadline - clock.now()), timer.signal);
  void waiting.then(refuse, cancelled);
  try {
    const result = await Promise.race([work, expired.promise]);
    if (clock.now() >= deadline) {
      throw new Error('Budget append unavailable');
    }
    return result;
  } finally {
    timer.abort();
  }
}

/** Include time spent waiting for permission to dispatch a call. */
export interface DispatchQueueDeadline {
  /** Stop waiting at this point on the dispatch clock in milliseconds. */
  queueDeadline: number;
}

/** Keep a queued access check within its original validity period. */
export interface AccessDeadlineOptions extends BudgetDeadlineOptions {
  /** Check the original permission and retain its deadline if supplied. */
  checkAccess?: (() => Promise<void>) | undefined;
  /** Use an earlier deadline when the caller has less time remaining. */
  deadline?: number | undefined;
}

/** Cap the check at two seconds while preserving any shorter deadline the caller already has. */
export function accessDeadline({ clock, checkAccess, deadline }: AccessDeadlineOptions) {
  const original = deadline ?? knownAccessDeadline(checkAccess);
  const fallback = clock.now() + 2000;
  if (typeof original === 'number') {
    return Math.min(original, fallback);
  }
  return fallback;
}

/** Recover the original time limit from a supplied access check so queueing cannot extend it. */
export function knownAccessDeadline(checkAccess?: () => Promise<void>) {
  const deadline: unknown = Reflect.get(checkAccess ?? {}, 'deadline');
  if (typeof deadline === 'number') {
    return deadline;
  }
  return undefined;
}

/** Bound the caller's wait without releasing ownership of unfinished serial work. */
export function withinAdmissionDeadline<Value>(work: Promise<Value>,
  admitted: Promise<number>, queueDeadline: number, options: BudgetDeadlineOptions) {
  /**
   * Start enforcing the access deadline when the command leaves the queue, while the outer wait
   * still limits total time.
   */
  async function waitForAdmission() {
    const accessDeadline = await admitted;
    return withinBudgetDeadline(work, accessDeadline, options);
  }
  const result = Promise.race([work, waitForAdmission()]);
  return withinBudgetDeadline(result, queueDeadline, options);
}
