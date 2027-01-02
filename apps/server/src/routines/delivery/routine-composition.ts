/** @file Connect a claimed routine to Computer preparation and one delivery attempt. */
import { loadRoutinePreparation } from '../preparation/routine-session.ts';
import { prepareRoutineComputer } from '../preparation/routine-computer.ts';
import { createRoutineSender } from './routine-sender.ts';
import { routineCompanyPreflightFromCustody } from '../restrictions/routine-company-preflight.ts';
import { routineBudgetOwnerMatches } from './routine-delivery-owner.ts';
import type { ReadyRoutineComputer, RoutineAttempt, RoutineBudget } from '../execution.types.ts';
import { RoutineReply } from '../choices.ts';

type Preparation = Parameters<typeof prepareRoutineComputer>;
const leadershipCheckMs = 2_000;
type Wake = (assistantId: string, signal?: AbortSignal) => Promise<ReadyRoutineComputer>;
type DeliveryWorker = Pick<Preparation[1], 'silo' | 'binding' | 'workerId' | 'now'>;
type Leadership = { signal: AbortSignal; checkCurrent: (deadline: number) => Promise<boolean> };
type CheckedDue = { status: typeof RoutineReply.Confirmed; executionAvailable: false; routineId: string;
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
  budget: RoutineBudget, wake: Wake)
{
  const enabled = options.enabled === true && options.replay !== true;
  const preflightFromCustody = routineCompanyPreflightFromCustody(store, identity.binding,
    identity.silo, options.loadConfiguration, options.custody);
  /** Validate the company account for this run and the selected Computer generation. */
  async function preflight(run: Run, generation: number): Promise<CompanyBinding>
  {
    const checked = await preflightFromCustody(run, generation);
    /** Repeat the company check immediately before using the saved selection. */
    async function confirmCurrent()
    {
      await checked.confirmCurrent();
    }
    return { ...checked, confirmCurrent };
  }
  const deliver = createRoutineDelivery(store, identity, budget, wake, preflight);
  /** Deliver a checked occurrence with the current company account and leadership. */
  async function receive(due: CheckedDue, leadership: Leadership)
  {
    if (!enabled)
      return { status: RoutineReply.Unconfirmed };
    return deliver(due, leadership);
  }
  return receive;
}

/** Carry the claimed occurrence into the saved preparation and one sender attempt. */
export function createRoutineDelivery(store: Preparation[0], identity: DeliveryWorker,
  budget: RoutineBudget, wake: Wake, companyPreflight: CompanyPreflight)
{
  const { actor, owner } = budget;
  /** Require the original budget owner and dispatch leadership for this one occurrence. */
  async function receive(due: CheckedDue, leadership: Leadership)
  {
    if (due.status !== RoutineReply.Confirmed || due.executionAvailable !== false ||
        leadership.signal.aborted || identity.silo !== identity.binding.silo ||
        !routineBudgetOwnerMatches(owner, actor, store, identity.silo)) {
      return { status: RoutineReply.Unconfirmed };
    }
    /** Check that both leaders still hold authority within the same deadline. */
    async function checkCurrent(deadline: number)
    {
      if (leadership.signal.aborted)
        return false;
      const budgetCurrent = await owner.checkCurrent(deadline);
      if (!budgetCurrent || leadership.signal.aborted)
        return false;
      const schedulerCurrent = await leadership.checkCurrent(deadline);
      if (!schedulerCurrent || leadership.signal.aborted)
        return false;
      return owner.checkCurrent(deadline);
    }
    if (!await checkCurrent(performance.now() + leadershipCheckMs)) {
      return { status: RoutineReply.Unconfirmed };
    }
    const worker = { ...identity, signal: leadership.signal, checkCurrent };
    const input = { routineId: due.routineId, occurrenceId: due.occurrenceId };
    const attempt = { input, senderAttemptId: due.turnId };
    const options = { enabled: true, companyPreflight };
    const composition = createRoutineComposition(options, store, worker, attempt, actor);
    return composition.send(wake);
  }
  return receive;
}

// Keep this internal entry disabled until company calls and Ask are connected.
/** Assemble a single sender for a prepared run only when delivery is explicitly enabled. */
export function createRoutineComposition(options: Options,
  store: Preparation[0], suppliedWorker: Preparation[1] & { signal?: AbortSignal },
  attempt: RoutineAttempt, actor: Preparation[3])
{
  const { input: raw, senderAttemptId } = attempt;
  const enabled = options.enabled === true && options.replay !== true;
  const companyPreflight = options.companyPreflight;
  const worker = { ...suppliedWorker };
  let used = false;

  /** Wake the Computer, reload access and prepare the selected thread before sending. */
  async function send(wake: Wake)
  {
    const unconfirmed = { status: RoutineReply.Unconfirmed };
    if (!enabled || used || !companyPreflight) {
      return unconfirmed;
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
      const computer = {
        link: ready.link, generation: ready.generation, confirmCompany: company.confirmCurrent,
      };
      const selection = await prepareRoutineComputer(store, worker, input, actor, computer);
      const senderOptions = { ...options, confirmCompany: company.confirmCurrent,
        configurationDigest: company.configurationDigest,
        custodyRecordVersion: company.custodyRecordVersion,
        confirmCredentialUse: company.confirmCredentialUse };
      const sender = createRoutineSender(senderOptions, store, worker, input,
        selection, senderAttemptId);
      /** Reuse the connection that was checked when preparing the thread. */
      function connected()
      {
        return Promise.resolve(ready.link);
      }
      return await sender.send(connected, worker.signal);
    } catch {
      // Keep private failures hidden and never infer that an uncertain operation was unsent.
      return unconfirmed;
    }
  }
  return { send };
}
