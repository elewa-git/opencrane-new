import { matchesObservation, observedPayload, reconcileCharge } from './settlement/settlement-amount.ts';
import { sha256Hex } from '@opencrane/events/digest';
import { BudgetWriter, withinBudgetDeadline, withinAdmissionDeadline, accessDeadline, knownAccessDeadline,
  type DispatchQueueDeadline } from '@opencrane/budgets-writer';
import { prepareCeilingChange, readQueuedCeilingReceipt } from '@opencrane/budgets-ceilings';
import { CeilingReceiptRecovery } from '@opencrane/budgets-ceilings/recovery';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { budgetCallDispatchAdmittedDataSchema } from '@opencrane/events/budget-reservations';
import {
  effectResolvedDataSchema,
  effectUncertainDataSchema,
  effectObservedDataSchema,
} from '@opencrane/events';
import { providerDispatchedSchema } from '@opencrane/events-models-providers';
import type { EventEnvelope } from '@opencrane/events/envelope';
import { checkedManagedReservation } from '@opencrane/budgets-reservations';
import { budgetStopId, exceededReasons } from '@opencrane/budgets-replay';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import { settledUnits } from '@opencrane/budgets-replay/totals';
import type { ReportedUsage, BudgetState, ModelCall, ModelUsage }
  from '@opencrane/budgets-replay/types';
import { models } from '@opencrane/models-pricing';
import { data } from '@opencrane/events/envelope';

import { history } from '@opencrane/event-store';
import { hasCallEvidence, requireOrganisationTurn, retryReservation, type CallRetry,
  wasAdmitted, checkDispatchBinding,
  checkRootDispatch, checkRootGrant, checkRootReservation, setRootAllowance,
  stopRootAtCeiling } from './root-budget.ts';
import { readRootStopEvidence, saveRootStop, type RootStopReason } from '../root-stop-evidence.ts';
import { checkBudget as checkBudgetRefusal, recordRefusedWork, requireBudget } from './budget-refusal.ts';
import { migrateBudgetDefault } from '@opencrane/budgets-ceilings/migration';
import { envelope } from '@opencrane/event-store';
export { BudgetRefused } from './budget-refusal.ts';

// Allow three minutes for usage reports before recording a missing result.
const SETTLE_TIMEOUT_MS = 180_000;

export class BudgetActor {
  readonly state = emptyBudget();
  private readonly writer: BudgetWriter;
  private commandDeadline = Infinity;
  private readonly ceilingReceipts = new CeilingReceiptRecovery();
  private queue = Promise.resolve();
  private reservationsStopped = false;
  private readonly timedOut = new Set<string>();
  readonly store: EventStore;
  readonly silo: string;
  readonly now: () => Date;
  /** Bind one writer to its silo, event store and clock. */
  constructor(store: EventStore, silo: string, now = /** Date each budget event at the time of use. */
    () => new Date()) {
    this.store = store;
    this.silo = silo;
    this.now = now;
    this.writer = new BudgetWriter(store, silo, this.apply.bind(this));
  }
  // Call only after winning the process leadership lease. A new append fences the old leader.
  /** Replay the budget stream before accepting changes from this process. */
  async start(dailyCeilingCents = 2000, ceilingCents = 20000, defaultPayingGroupId?: string) {
    if (defaultPayingGroupId) await migrateBudgetDefault(this.store, this.silo, defaultPayingGroupId);
    for (const row of await history(this.store, `budget-${this.silo}`, this.silo)) {
      this.writer.accept(row);
    }
    if (!this.writer.sequence) await this.append('budget.ceiling_set', { scope: 'global', dailyCeilingCents, ceilingCents, setBy: 'installation', ...(defaultPayingGroupId ? { defaultPayingGroupId } : {}) });
    await this.append('budget.period_started', { periodStart: this.monthStart() });
  }
  /** Run each operation after its predecessor and keep the original waiting deadline. */
  private serial<T>(work: () => Promise<T>, deadline = this.store.clock.now() + 2000,
    startAccessAfterQueue = false): Promise<T> {
    const admitted = Promise.withResolvers<number>();
    /** Recover pending writes before giving this operation its turn. */
    const run = async () => {
      if (this.store.clock.now() >= deadline) throw new Error('Budget append unavailable');
      await this.writer.recover(deadline);
      this.commandDeadline = startAccessAfterQueue
        ? Math.min(deadline, this.store.clock.now() + 2000) : deadline;
      admitted.resolve(this.commandDeadline);
      return work();
    };
    const result = this.queue.then(run);
    /** Release the queue even if the caller receives a refusal. */
    function finished() {}
    this.queue = result.then(finished, finished);
    const options = { clock: this.store.clock };
    if (startAccessAfterQueue) {
      return withinAdmissionDeadline(result, admitted.promise, deadline, options);
    }
    return withinBudgetDeadline(result, deadline, options);
  }
  /** Keep the earlier limit when a command also has a short access check. */
  private accessDeadline(checkAccess?: () => Promise<void>, deadline?: number) {
    const options = { clock: this.store.clock, checkAccess, deadline };
    return accessDeadline(options);
  }
  /** Write one budget event and carry its access check through to the append. */
  private async append(type: string, payload: unknown, id: string = randomUUID(),
    confirmAccess?: () => Promise<void>, deadline?: number) {
    const event = envelope(this.silo, `budget-${this.silo}`, type, payload, id, this.now());
    const expires = Math.min(this.commandDeadline, this.accessDeadline(confirmAccess, deadline));
    const validate = this.requireReservationWrites.bind(this, event, confirmAccess);
    await this.writer.append(event, expires, validate, confirmAccess);
  }
  /** Require a checked provider selection after a switch to managed calls. */
  private requireReservationWrites(event: EventEnvelope, confirmAccess?: () => Promise<void>) {
    if (event.type !== 'budget.reserved' || !this.reservationsStopped) return;
    // Require validated call facts and the check used again after a switch-on race.
    if (!confirmAccess || !checkedManagedReservation(event)) {
      throw new Error('Provider setup changed');
    }
  }
  /** Apply the saved change before considering the next command. */
  private apply(row: StoredEvent) {
    // Restore the last applied state if a fold fails partway through changing money.
    const previous = structuredClone(this.state);
    try {
      this.ceilingReceipts.apply(row.event, row.sequence, this.state);
    } catch (error) {
      Object.assign(this.state, previous);
      throw error;
    }
    if (row.event.type === 'provider.managed_calls_enabled') {
      this.reservationsStopped = true;
    }
  }

  /** Recover an earlier ceiling change before considering another write. */
  async configure(raw: unknown, commandId: string = randomUUID(), expectedSequence?: number,
    fresh?: () => Promise<void>) {
    const originalDeadline = knownAccessDeadline(fresh);
    const preparationDeadline = Math.min(originalDeadline ?? Infinity, performance.now() + 10_000);
    const preparing = prepareCeilingChange(this, raw, commandId,
      fresh, preparationDeadline);
    const prepared = await withinBudgetDeadline(preparing, preparationDeadline);
    /** Look for a saved reply again after waiting for earlier changes to finish. */
    const save = async () => {
      if (prepared.status !== 'ready') return prepared;
      const saved = await readQueuedCeilingReceipt(this, prepared.payload, commandId,
        prepared.sequence, this.commandDeadline);
      if (saved) {
        await fresh?.();
        return saved;
      }
      // Check again after queue waiting, because another command may have changed the revision.
      if (expectedSequence !== undefined && expectedSequence !== this.state.sequence) {
        return { status: 'conflict' as const };
      }
      await this.append('budget.ceiling_set', prepared.payload, commandId, fresh);
      return this.ceilingReceipts.receipt(this.state);
    };
    return this.serial(save, this.accessDeadline(fresh, originalDeadline));
  }
  /** Queue a run’s spending limit alongside other budget changes so they see the same order. */
  setRootAllowance(raw: unknown, fresh?: () => Promise<void>,
    deadline?: number) {
    /** Save the allowance through the same writer as every other spending change. */
    const append = async (type: string, payload: unknown) => {
      await fresh?.();
      await this.append(type, payload, undefined, fresh, deadline);
    };
    /** Recheck access after waiting, even when a retry would return a previously saved limit. */
    const save = async () => {
      // Keep the original access check through queueing, including saved-root retries.
      await fresh?.();
      return setRootAllowance(this.state, this.silo, this.now(), raw, append);
    };
    return this.serial(save, this.accessDeadline(fresh, deadline));
  }
  /** Keep the evidence for stopping work with the original spending limit. */
  async stopRoot(rootId: string, reason: RootStopReason, subject: string, position: number) {
    const source = await readRootStopEvidence(this.store, subject, position);
    const append = this.append.bind(this);
    const save = saveRootStop.bind(undefined, this.state, this.silo, rootId, reason, source, append);
    return this.serial(save);
  }
  /**
   * Check recorded spending before giving the call an identifier for later usage reports. A retry
   * can recover the original identifier without setting money aside.
   */
  beginCall(call: ModelCall, fresh?: () => Promise<void>, admittedAt?: number,
    rootId?: string, retry?: CallRetry,
    rootTurn?: Pick<ModelCall, 'turnId' | 'threadId'>) {
    return this.serial(async () => {
      // A personal dispatch may have been saved since the gateway checked the payer.
      requireOrganisationTurn(this.state, call);
      const saved = await retryReservation(this.state, call, rootId, retry,
        this.hasDispatchEvidence.bind(this), fresh);
      if (saved !== undefined) {
        await checkRootGrant(this.state, call, rootId, this.now(), fresh,
          this.append.bind(this), admittedAt, rootTurn, true);
        return saved;
      }
      if (!models.some(row => row.id === call.model && row.priceTableId === call.priceTableId && !row.retired)) throw new Error('Unknown model tariff');
      if (!call.payingGroupId) throw new Error('Paying group unavailable');
      const root = await checkRootReservation(this.state, call, rootId, rootTurn, fresh);
      if (root) admittedAt = root.position;
      const stopId = budgetStopId(this.state, call, this.now(), admittedAt);
      if (stopId !== undefined) {
        await recordRefusedWork(this.state, call, stopId, fresh, this.append.bind(this));
        await stopRootAtCeiling(this.state, root, stopId, this.append.bind(this));
        requireBudget(this.state, call, this.now(), admittedAt);
      }
      const reasons = exceededReasons(this.state, call, this.now());
      if (reasons.length) {
        const work = { conversationId: call.conversationId, turnId: call.turnId };
        const exhaustion = { reasons, work };
        await fresh?.();
        await this.append('budget.exhausted', exhaustion);
        const stopId = budgetStopId(this.state, call, this.now(), admittedAt)!;
        await stopRootAtCeiling(this.state, root, stopId, this.append.bind(this));
        requireBudget(this.state, call, this.now());
      }
      await fresh?.();
      const id = randomUUID();
      // The existing event links a single send to its later usage. It sets aside no money.
      await this.append('budget.reserved', { reservationId: id, permitId: id, amountCents: 0,
        payingGroupId: call.payingGroupId, assistantId: call.assistantId, modelCall: call,
        dispatchGate: 1, ...retry, ...(rootId === undefined ? {} : { rootId }) }, undefined, fresh);
      return id;
    }, this.accessDeadline(fresh));
  }
  /** Check a proposed call against spending and record a refusal when needed. */
  checkBudget(call: ModelCall, fresh: () => Promise<void>, admittedAt: number, rootId?: string) {
    /** Use the same order as calls already waiting to reserve money. */
    const check = () => checkBudgetRefusal(this.state, call, fresh, admittedAt,
      rootId, this.now, this.append.bind(this));
    return this.serial(check, this.accessDeadline(fresh));
  }
  /**
   * Check the writer against the saved log before relying on its totals. Repeat the check if a
   * local command ran during the read.
   */
  async requireCurrent(deadline: number) {
    for (;;) {
      const commands = this.queue;
      await withinBudgetDeadline(commands, deadline);
      if (this.writer.status !== 'ready' || performance.now() >= deadline) {
        throw new Error('Budget writer unavailable');
      }
      // Read outside the queue so slow proof reads cannot delay a call or Stop.
      const position = await this.store.head(`budget-${this.silo}`, deadline);
      if (performance.now() >= deadline) throw new Error('Budget writer unavailable');
      // Wait for and recheck any local command that overlapped this read, including lost replies.
      if (commands !== this.queue) continue;
      if (this.writer.status !== 'ready' || position !== this.writer.sequence) {
        throw new Error('Budget writer unavailable');
      }
      return;
    }
  }
  /**
   * Record permission for one send only. A lost reply can mean the provider already received the
   * request.
   */
  admitDispatch(raw: unknown, fresh: () => Promise<void>, admittedAt?: number,
    rootTurn?: Pick<ModelCall, 'turnId' | 'threadId'>, deadline?: number | DispatchQueueDeadline) {
    const parsed = budgetCallDispatchAdmittedDataSchema.parse(raw);
    const queueDeadline = typeof deadline === 'object' ? deadline.queueDeadline : undefined;
    const originalDeadline = typeof deadline === 'number' ? deadline : undefined;
    /**
     * Recheck access and spending after the queue wait so a new stop can still prevent the send.
     */
    const admit = async () => {
      const input = checkDispatchBinding(this.state, parsed);
      admittedAt = await checkRootDispatch(this.state, input, this.now(), fresh,
        this.append.bind(this), this.appendNotDispatched.bind(this), admittedAt, rootTurn);
      // Free checks have no paid turn position. They still respect administrative stops.
      const position = input.reservationId === undefined ? admittedAt ?? this.state.sequence : admittedAt;
      const existingStop = budgetStopId(this.state, input.modelCall, this.now(), position);
      if (existingStop !== undefined && input.reservationId !== undefined) {
        await recordRefusedWork(this.state, input.modelCall, existingStop, fresh, this.append.bind(this));
      }
      requireBudget(this.state, input.modelCall, this.now(), position);
      const reasons = input.reservationId === undefined
        ? [] : exceededReasons(this.state, input.modelCall, this.now());
      if (reasons.length) {
        const work = { conversationId: input.modelCall.conversationId,
          turnId: input.modelCall.turnId };
        await fresh();
        if (input.reservationId) await this.appendNotDispatched(input.reservationId);
        await this.append('budget.exhausted', { reasons, work });
        requireBudget(this.state, input.modelCall, this.now(), admittedAt);
      }
      // Recheck access after waiting in the queue, within the original time limit.
      try {
        await fresh();
      } catch (error) {
        if (input.reservationId !== undefined) {
          await this.appendNotDispatched(input.reservationId);
        }
        throw error;
      }
      // Treat even a lost reply as a possible send. Never return this permission twice.
      const dispatchId = randomUUID();
      await this.append('budget.call_dispatch_admitted', input, dispatchId, fresh,
        originalDeadline);
    };
    // Bound queue waiting by the single-use permit; start live write checks when admitted.
    const waitDeadline = queueDeadline ?? this.accessDeadline(fresh, originalDeadline);
    return this.serial(admit, waitDeadline, queueDeadline !== undefined);
  }
  /** Release held money only when the caller has ruled out a provider request. */
  releaseUndispatched(id: string) {
    return this.serial(async () => {
      const r = this.state.reservations.find(r => r.id === id);
      if (!r) throw new Error('Unmatched reservation');
      if (r.settledCents === 0 && !r.outcomeUnknown && !wasAdmitted(this.state, id)) return;
      if (r.settledCents !== undefined) throw new Error('Reservation already settled');
      // Call only with proof that the permit was not used for provider dispatch.
      await this.appendNotDispatched(id);
    });
  }
  /**
   * Verify the permit, model and price before counting usage. Handle a saved human resolution
   * separately.
   */
  settle(event: EventEnvelope) {
    return this.serial(async () => {
      if (event.silo !== this.silo) throw new Error('Wrong effect');
      if (event.type === 'effect.resolved') return this.settleResolution(event);
      if (event.type !== 'effect.observed') throw new Error('Wrong effect');
      const d = effectObservedDataSchema.parse(event.data);
      const r = this.state.reservations.find(r => r.id === d.permitId);
      if (!r || !matchesObservation(r, d) || !(await this.permitted(d.permitId, r.call.requestId))) {
        await this.alert(d.permitId); return;
      }
      await this.settleCharge(r, d.costCents, false, d.usage);
    });
  }
  /** Match the recorded resolution to the person and reservation it names. */
  private async settleResolution(event: EventEnvelope) {
    const d = effectResolvedDataSchema.parse(event.data);
    const r = this.state.reservations.find(r => r.id === d.reservationId && r.id === d.permitId);
    if (!r || event.principal?.kind !== 'human' || event.principal.id !== d.resolvedBy) throw new Error('Invalid resolution');
    /** Use dispatch records as evidence when releasing a disputed amount. */
    function provesNoDispatch(evidence: typeof d.evidence[number]) {
      return evidence.kind === 'dispatch_record';
    }
    const released = d.outcome === 'released' && d.evidence.every(provesNoDispatch);
    await this.settleCharge(r, d.settledCents, released);
  }
  /** Append only when the highest exact charge or the certainty of the report changes. */
  private async settleCharge(r: BudgetState['reservations'][number], cents: number, released = false, usage?: ReportedUsage) {
    const rows = await history(this.store, `effect-${r.id}`, this.silo);
    const { amount, exact, evidence, conflict } = reconcileCharge(r, rows, cents, usage);
    if (r.settledCents !== undefined && Boolean(r.outcomeUnknown) === conflict && settledUnits(r) === exact) return;
    await this.append('budget.settled', { reservationId: r.id, permitId: r.id,
      settledCents: amount, ...(amount > 0 && evidence ? { usage: evidence } : {}),
      ...(conflict ? { outcome: 'unknown' } : released ? { outcome: 'not_dispatched' } : {}) });
  }

  /** Keep the reason a final charge could not be established. */
  uncertain(id: string, reason: z.infer<typeof effectUncertainDataSchema>['reason']) {
    return this.serial(() => this.recordEffect(id, undefined, 'success', reason));
  }
  /** Queue the reported outcome alongside earlier changes to the reservation. */
  effect(id: string, usage?: ModelUsage, outcome: 'success' | 'error' = 'success') {
    return this.serial(() => this.recordEffect(id, usage, outcome));
  }
  /**
   * Match a report to its permit. Reopen an apparent zero charge if the call may have run without
   * reporting usage.
   */
  private async recordEffect(id: string, usage?: ModelUsage,
    outcome: 'success' | 'error' = 'success', reason = 'settle_timeout') {
    /** Match the reported outcome to its original reservation. */
    function matchesReservation(reservation: BudgetState['reservations'][number]) {
      return reservation.id === id;
    }
    const reservation = this.state.reservations.find(matchesReservation);
    if (!reservation || !(await this.permitted(id, reservation.call.requestId))) {
      await this.alert(id);
      return;
    }
    await this.recordEffectEvidence(reservation, usage, outcome, reason);
    if (!usage && outcome === 'success' && reservation.settledCents === 0 &&
        !reservation.outcomeUnknown) {
      // Mark the outcome pending if a call previously reported as free may have run.
      // Retry this write even when its uncertainty record already exists.
      const payload = {
        reservationId: id, permitId: id, settledCents: 0, outcome: 'unknown',
      };
      await this.append('budget.settled', payload);
    }
  }
  /** Save the provider evidence before settling the charge. */
  private async recordEffectEvidence(reservation: BudgetState['reservations'][number],
    usage: ModelUsage | undefined, outcome: 'success' | 'error', reason: string) {
    /** Price the report using the model and tariff of the original call. */
    function matchesTariff(model: (typeof models)[number]) {
      return model.id === reservation.call.model &&
        model.priceTableId === reservation.call.priceTableId;
    }
    const knownTariff = models.some(matchesTariff);
    const id = reservation.id;
    const observed = observedPayload(reservation, usage, outcome);
    const type = observed ? 'effect.observed' : 'effect.uncertain';
    const rows = await history(this.store, `effect-${id}`, this.silo);
    if (redundantTimeout(type, reason, rows)) {
      this.timedOut.add(id);
      return;
    }
    const uncertainty = {
      permitId: id, computerId: reservation.call.computerId,
      reason: knownTariff && !usage ? reason : 'unknown_tariff',
    };
    const payload = observed ? effectObservedDataSchema.parse(observed) :
      effectUncertainDataSchema.parse(uncertainty);
    const payloadText = JSON.stringify(payload);
    /** Recognise a repeated report even when the caller lost its reply. */
    function matchesPayload(row: (typeof rows)[number]) {
      return row.event.type === type && JSON.stringify(row.event.data) === payloadText;
    }
    /** Keep different kinds of evidence for the same reservation distinct. */
    function matchesType(row: (typeof rows)[number]) {
      return row.event.type === type;
    }
    if (rows.some(matchesPayload)) {
      if (type === 'effect.uncertain') this.timedOut.add(id);
      return;
    }
    let suffix = '';
    if (rows.some(matchesType)) {
      suffix = `:${sha256Hex(payloadText)}`;
    }
    const eventId = `${id}:${type}${suffix}`;
    const event = envelope(this.silo, `effect-${id}`, type, payload, eventId);
    const command = { event, expectedSequence: rows.at(-1)?.sequence ?? 0 };
    const result = await this.store.append(command);
    if (result.status !== 'appended') {
      throw new Error('Effect append failed');
    }
    // Skip later expiry reads only after the uncertainty record has been saved.
    if (type === 'effect.uncertain') this.timedOut.add(id);
  }
  /** Match the permit to an approval recorded for the same request. */
  private async permitted(permitId: string, requestId?: string) {
    if (!requestId) return true; // Reservations before P3-19 did not carry the request id.
    return (await history(this.store, `decision-${requestId}`, this.silo)).some(row => {
      const d = data(row.event);
      return row.event.type === 'decision.recorded' && d['outcome'] === 'allow' && d['permitId'] === permitId;
    });
  }
  /**
   * Record one security alert per permit when a report cannot be matched to an authorised call.
   */
  private async alert(permitId: string) {
    const subject = `security-${permitId}`;
    const id = `${permitId}:unmatched`;
    const rows = await history(this.store, subject, this.silo);
    if (rows.some(row => row.event.id === id)) return;
    const event = { ...envelope(this.silo, subject, 'security.alert_raised', {
      alertId: id, severity: 'high', reason: 'effect_without_permit',
    }, id), correlation: { permit: permitId } };
    const result = await this.store.append({ event, expectedSequence: rows.at(-1)?.sequence ?? 0 });
    if (result.status !== 'appended') throw new Error('Security alert unavailable');
  }
  /** Use the first instant of the current UTC month for monthly accounting. */
  private monthStart() { return `${this.now().toISOString().slice(0, 7)}-01T00:00:00.000Z`; }
  /** Record a change of spending period in the same queue as charges. */
  period() {
    return this.serial(async () => {
      if (this.state.periodStart !== this.monthStart()) await this.append('budget.period_started', { periodStart: this.monthStart() });
    });
  }
  /** Check unsettled reservations for an expired settlement deadline. */
  async expire() {
    for (const reservation of this.state.reservations) {
      if (!this.timedOut.has(reservation.id) && reservation.settledCents === undefined &&
          this.now().getTime() - Date.parse(reservation.time) > SETTLE_TIMEOUT_MS) {
        const expireReservation = this.expireReservation.bind(this, reservation);
        await this.serial(expireReservation);
      }
    }
  }
  /**
   * Mark a timed-out call as unsent only when its dispatch checks rule out a send. Keep other
   * outcomes open for late reports.
   */
  private async expireReservation(reservation: BudgetState['reservations'][number]) {
    if (reservation.settledCents !== undefined) {
      return;
    }
    // Older calls have no recorded one-use dispatch gate.
    if (reservation.dispatchGate === undefined) {
      await this.closeExpiredReservation(reservation);
      await this.recordEffectEvidence(reservation, undefined, 'success', 'settle_timeout');
      return;
    }
    const dispatched = await this.providerDispatched(reservation);
    const hasEvidence = await hasCallEvidence(this.store, this.silo, reservation.id);
    if (!wasAdmitted(this.state, reservation.id) && !dispatched && !hasEvidence) {
      // Release only when no send permission or other call evidence exists.
      // Retry the evidence check on the next pass if a read fails.
      await this.appendNotDispatched(reservation.id);
      return;
    }
    if (dispatched) {
      await this.alert(reservation.id);
    }
    await this.closeExpiredReservation(reservation);
    await this.recordEffectEvidence(reservation, undefined, 'success', 'settle_timeout');
  }
  /** Save expiry once so that replay cannot reopen a timed out reservation. */
  private async closeExpiredReservation(reservation: BudgetState['reservations'][number]) {
    if (reservation.expired) {
      return;
    }
    // Save refusal before uncertainty so replay and an earlier clock cannot reopen the call.
    await this.append('budget.reservation_expired', { reservationId: reservation.id });
  }
  /** Record a zero charge only after ruling out every form of dispatch. */
  private async appendNotDispatched(reservationId: string) {
    /** Find the original reservation before changing its recorded outcome. */
    function matchesReservation(saved: BudgetState['reservations'][number]) {
      return saved.id === reservationId;
    }
    const reservation = this.state.reservations.find(matchesReservation);
    if (!reservation || await this.hasDispatchEvidence(reservation)) {
      throw new Error('Call may have been dispatched');
    }
    const payload = {
      reservationId, permitId: reservationId, settledCents: 0, outcome: 'not_dispatched',
    };
    await this.append('budget.settled', payload);
  }
  /** Look for a dispatch recorded by the gateway or the provider check. */
  private async hasDispatchEvidence(reservation: BudgetState['reservations'][number]) {
    return wasAdmitted(this.state, reservation.id) || await this.providerDispatched(reservation) ||
      await hasCallEvidence(this.store, this.silo, reservation.id);
  }
  /** Verify provider dispatch using the identity saved with the reservation. */
  private async providerDispatched(reservation: BudgetState['reservations'][number]) {
    if (reservation.call.assistantId !== 'provider-verification') {
      return false;
    }
    // Use the provider stream stored as computerId for provider checks.
    const rows = await history(this.store, reservation.call.computerId, this.silo);
    /** Match the saved dispatch to this reservation before relying on it. */
    function matchesDispatch(row: (typeof rows)[number]) {
      if (row.event.type !== 'provider.verification_dispatched') {
        return false;
      }
      const dispatch = providerDispatchedSchema.parse(row.event.data);
      return dispatch.reservationId === reservation.id;
    }
    return rows.some(matchesDispatch);
  }
  /** Handle a recorded computer loss in order with other spending changes. */
  async computerLostRecorded(subject: string, eventId: string) {
    if (!/^computer-[\w-]+$/u.test(subject)) {
      throw new Error('Wrong computer stream');
    }
    /** Leave later reservations alone if the computer was claimed again. */
    async function applyLoss(this: BudgetActor) {
      const rows = await history(this.store, subject, this.silo);
      /** Locate the exact loss event supplied by the worker. */
      function matchesLoss(row: typeof rows[number]) {
        return row.event.id === eventId;
      }
      const loss = rows.find(matchesLoss);
      if (loss?.event.type !== 'computer.lost') {
        throw new Error('Computer loss not recorded');
      }
      /** Ignore activity that cannot replace the lost computer. */
      function isLifecycle(row: typeof rows[number]) {
        return ['computer.claimed', 'computer.ready', 'computer.suspended',
          'computer.resumed', 'computer.lost', 'computer.retired'].includes(row.event.type);
      }
      const lifecycle = rows.filter(isLifecycle);
      if (lifecycle.at(-1)?.event.id !== eventId) {
        return;
      }
      const computerId = z.string().parse(data(loss.event)['computerId']);
      // Compare saved event positions. Computer ids survive a new claim and clocks can differ.
      const budgetRows = await history(this.store, `budget-${this.silo}`, this.silo);
      const openedBeforeLoss = new Set<string>();
      for (const row of budgetRows) {
        if (row.sequence < loss.sequence && row.event.type === 'budget.reserved') {
          openedBeforeLoss.add(z.string().parse(data(row.event)['reservationId']));
        }
      }
      for (const reservation of this.state.reservations) {
        if (reservation.call.computerId === computerId &&
            reservation.settledCents === undefined && openedBeforeLoss.has(reservation.id)) {
          await this.recordEffect(reservation.id, undefined, 'success', 'computer_lost');
        }
      }
    }
    const apply = applyLoss.bind(this);
    return this.serial(apply);
  }
  /** Recover the recorded effect by identity before settling it. */
  async settleRecorded(id: string, eventId: string) {
    const row = (await history(this.store, `effect-${id}`, this.silo)).find(row => row.event.id === eventId);
    if (!row) throw new Error('Effect not recorded');
    await this.settle(row.event);
  }
}

/** Avoid a second uncertain outcome when a settlement already timed out. */
function redundantTimeout(type: string, reason: string, rows: Awaited<ReturnType<typeof history>>) {
  return type === 'effect.uncertain' && reason === 'settle_timeout' && rows.some(row => row.event.type === type);
}
