/** @file Connect a claimed routine to Computer preparation and one delivery attempt. */
import { loadRoutinePreparation } from '../preparation/routine-session.ts';
import { prepareRoutineComputer } from '../preparation/routine-computer.ts';
import { createRoutineSender } from './routine-sender.ts';
import { routineCompanyPreflightFromCustody } from '../../routine-company-preflight.ts';
import { bindRoutineBudgetOwner, routineBudgetOwnerMatches }
  from './routine-delivery-owner.ts';

type Preparation = Parameters<typeof prepareRoutineComputer>;
type Ready = { link: Preparation[4]; generation: number };
type Wake = (assistantId: string, signal?: AbortSignal) => Promise<Ready>;
type DeliveryWorker = Pick<Preparation[1], 'silo' | 'binding' | 'workerId' | 'now'>;
type Leadership = { signal: AbortSignal; checkCurrent: (deadline: number) => Promise<boolean> };
type CheckedDue = { status: 'confirmed'; executionAvailable: false; routineId: string;
  occurrenceId: string; turnId: string };
type Run = Awaited<ReturnType<typeof loadRoutinePreparation>>['run'];
type CompanyBinding = { occurrenceId: string; rootId: string; computerGeneration: number;
  configurationDigest: string; custodyRecordVersion: string;
  confirmCurrent: () => Promise<void>;
  confirmCredentialUse: (authorisedVersion: string) => Promise<string> };
type CompanyPreflight = (run: Run, generation: number) => Promise<CompanyBinding>;
type Options = { enabled?: boolean; replay?: boolean; companyPreflight?: CompanyPreflight };
type CompanyDeliveryOptions = {
  enabled?: boolean;
  replay?: boolean;
  loadConfiguration: Parameters<typeof routineCompanyPreflightFromCustody>[3];
  custody: Parameters<typeof routineCompanyPreflightFromCustody>[4];
};

/** Bind the saved company account and credential to the existing routine hand-off. */
export function createRoutineCompanyDelivery(options: CompanyDeliveryOptions,
  store: Preparation[0], identity: DeliveryWorker,
  actor: Preparation[3], wake: Wake,
  owner: ReturnType<typeof bindRoutineBudgetOwner>) {
  const enabled = options.enabled === true && options.replay !== true;
  const preflightFromCustody = routineCompanyPreflightFromCustody(store, identity.binding,
    identity.silo, options.loadConfiguration, options.custody);
  /** Validate the company account for this run and the selected Computer generation. */
  async function preflight(run: Run, generation: number): Promise<CompanyBinding> {
    const checked = await preflightFromCustody(run, generation);
    /** Repeat the company check immediately before using the saved selection. */
    async function confirmCurrent() {
      await checked.confirmCurrent();
    }
    return { ...checked, confirmCurrent };
  }
  const deliver = createRoutineDelivery(store, identity, actor, wake, owner, preflight);
  /** Deliver a checked occurrence with the current company account and leadership. */
  async function receive(due: CheckedDue, leadership: Leadership) {
    if (!enabled) return { status: 'unknown' as const };
    return deliver(due, leadership);
  }
  return receive;
}

/** Carry the claimed occurrence into the saved preparation and one sender attempt. */
export function createRoutineDelivery(store: Preparation[0], identity: DeliveryWorker, actor: Preparation[3], wake: Wake,
  owner: ReturnType<typeof bindRoutineBudgetOwner>, companyPreflight: CompanyPreflight) {
  /** Require the original budget owner and dispatch leadership for this one occurrence. */
  async function receive(due: CheckedDue, leadership: Leadership) {
    if (due.status !== 'confirmed' || due.executionAvailable !== false ||
        leadership.signal.aborted || identity.silo !== identity.binding.silo ||
        !routineBudgetOwnerMatches(owner, actor, store, identity.silo)) {
      return { status: 'unknown' as const };
    }
    /** Check that both leaders still hold authority within the same deadline. */
    async function checkCurrent(deadline: number) {
      if (leadership.signal.aborted) return false;
      const budgetCurrent = await owner.checkCurrent(deadline);
      if (!budgetCurrent || leadership.signal.aborted) return false;
      const schedulerCurrent = await leadership.checkCurrent(deadline);
      if (!schedulerCurrent || leadership.signal.aborted) return false;
      return owner.checkCurrent(deadline);
    }
    if (!await checkCurrent(performance.now() + 2000)) {
      return { status: 'unknown' as const };
    }
    const worker = { ...identity, signal: leadership.signal, checkCurrent };
    const input = { routineId: due.routineId, occurrenceId: due.occurrenceId };
    const composition = createRoutineComposition({ enabled: true, companyPreflight }, store, worker,
      input, actor, due.turnId);
    return composition.send(wake);
  }
  return receive;
}

// Keep this internal entry disabled until company calls and Ask are connected.
/** Assemble a single sender for a prepared run only when delivery is explicitly enabled. */
export function createRoutineComposition(options: Options,
  store: Preparation[0], suppliedWorker: Preparation[1] & { signal?: AbortSignal }, raw: Preparation[2],
  actor: Preparation[3], senderAttemptId: string) {
  const enabled = options.enabled === true && options.replay !== true;
  const companyPreflight = options.companyPreflight;
  const worker = { ...suppliedWorker };
  let used = false;

  /** Wake the Computer, reload access and prepare the selected thread before sending. */
  async function send(wake: Wake) {
    const unknown = { status: 'unknown' as const };
    if (!enabled || used || !companyPreflight) {
      return unknown;
    }
    used = true;
    try {
      const input = structuredClone(raw);
      const prepared = await loadRoutinePreparation(store, worker, input);
      await prepared.checkAccess();
      const ready = await wake(prepared.run.definition.assistantId, worker.signal);
      const company = await companyPreflight(prepared.run, ready.generation);
      if (company.occurrenceId !== prepared.run.occurrenceId ||
          company.rootId !== prepared.run.rootId ||
          company.computerGeneration !== ready.generation) {
        throw new Error('Routine company unavailable');
      }
      // Reload history and access after wake; its wait may exceed the earlier write deadline.
      const selection = await prepareRoutineComputer(store, worker, input, actor,
        ready.link, ready.generation, company.confirmCurrent);
      const senderOptions = { ...options, confirmCompany: company.confirmCurrent,
        configurationDigest: company.configurationDigest,
        custodyRecordVersion: company.custodyRecordVersion,
        confirmCredentialUse: company.confirmCredentialUse };
      const sender = createRoutineSender(senderOptions, store, worker, input,
        selection, senderAttemptId);
      /** Reuse the connection that was checked when preparing the thread. */
      function connected() {
        return Promise.resolve(ready.link);
      }
      return await sender.send(connected, worker.signal);
    } catch {
      // Keep private failures hidden and never infer that an uncertain operation was unsent.
      return unknown;
    }
  }
  return { send };
}
