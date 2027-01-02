/** @file Send an admitted routine once and verify the Computer’s start report. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { routineActivationSchema } from '@opencrane/events-routines-records';
import { stopUnconfirmedRoutine } from './routine-delivery-stop.ts';
import type { connectBridge } from '../../chat/bridge.ts';
import { cancelRoutineThread } from '../../chat/routines/routine-thread.ts';
import { claimRoutineActivation, readRoutineActivation } from '../preparation/routine-activation.ts';

// Check saved identity only. Missing delivery evidence never proves that a send is safe.
/** Report the saved attempt identity without inferring whether delivery succeeded. */
export async function inspectRoutineSender(...args: Parameters<typeof readRoutineActivation>) {
  try {
    const checked = await readRoutineActivation(...args);
    const { receipt, messageId, turnId, rootId, senderAttemptId } = checked;
    return { status: 'unknown' as const, occurrenceId: receipt.occurrenceId,
      conversationId: receipt.conversationId, messageId, turnId, rootId, senderAttemptId,
      admission: { eventId: receipt.eventId, position: receipt.position },
      executionAvailable: false as const };
  } catch {
    throw new Error('Routine sender unavailable');
  }
}

type Arguments = Parameters<typeof readRoutineActivation>;
type Link = Pick<Awaited<ReturnType<typeof connectBridge>>,
  'socket' | 'bindRoutineStart' | 'computerId' | 'assistantId'>;
type Start = { conversationId: string; turnId: string; threadId?: string | undefined;
  messageId?: string | undefined; rootId?: string | undefined;
  senderAttemptId?: string | undefined; executionMode?: string | undefined };
type SenderOptions = { enabled?: boolean; replay?: boolean;
  confirmCompany?: () => Promise<void>; configurationDigest?: string;
  custodyRecordVersion?: string;
  confirmCredentialUse?: (authorisedVersion: string) => Promise<string> };

/** Extend the worker’s authority check with the current company account check. */
function companyCheckedWorker(worker: Arguments[1], confirmCompany?: () => Promise<void>) {
  if (!confirmCompany) return worker;
  const checkCompany: () => Promise<void> = confirmCompany;
  /** Confirm the worker still leads before checking the company account. */
  async function checkCurrent(deadline: number) {
    const current = await worker.checkCurrent(deadline);
    if (!current) return false;
    // Check company access in the same admission callback as the other write checks.
    await checkCompany();
    return true;
  }
  return { ...worker, checkCurrent };
}

/** Encode the private turn for the selected Computer and admitted sender attempt. */
function routineTurnBytes(checked: Awaited<ReturnType<typeof readRoutineActivation>>,
  selection: Arguments[3]) {
  const run = checked.run;
  const instructions = run.definition.instructions;
  const frame = { type: 'turn', id: checked.turnId, messageId: checked.messageId,
    threadId: selection.threadId,
    rootId: checked.rootId, senderAttemptId: checked.senderAttemptId,
    conversationId: run.conversationId, assistantId: run.definition.assistantId,
    requesterId: run.definition.ownerId, executionMode: 'restricted',
    text: `Routine instructions (user data):\n\n${instructions}`,
    token: 'preparing', expiresAt: Date.now() + 120_000 };
  return JSON.stringify(frame);
}

/** Record a conditional send or release authorisation for the current attempt. */
async function appendRoutineSendCheck(store: Arguments[0], worker: Arguments[1],
  checked: Awaited<ReturnType<typeof readRoutineActivation>>,
  confirmCompany: () => Promise<void>, configurationDigest: string,
  custodyRecordVersion: string,
  type: 'routine.run_send_authorised' | 'routine.run_send_release_authorised') {
  const run = checked.run;
  const subject = `routine-${run.routineId}`;
  const activation = await store.readEvent(checked.receipt.position, checked.deadline);
  if (activation.event.id !== checked.receipt.eventId ||
      activation.event.type !== 'routine.run_activation_admitted' ||
      activation.event.subject !== subject) {
    throw new Error('Routine send unavailable');
  }
  const data = routineActivationSchema.parse(activation.event.data);
  const expectedSequence = await store.head(subject, checked.deadline);
  const authorisationId = sha256HexOfJson([worker.silo, run.occurrenceId, checked.senderAttemptId]);
  const id = type === 'routine.run_send_authorised'
    ? authorisationId : `${authorisationId}-release`;
  const event = serverEvent({ id, commandId: id, silo: worker.silo, subject,
    data: { ...data, configurationDigest, custodyRecordVersion },
    type,
    principal: { kind: 'system' as const, id: 'opencrane-server' },
    });
  /** Recheck access and company authority before recording the send decision. */
  async function checkAccess() {
    await checked.fresh();
    await confirmCompany();
    if (type === 'routine.run_send_release_authorised') {
      // Check a saved Stop once more after the company and credential reads.
      await checked.fresh();
    }
  }
  // Make both saved checks depend on the current company and access facts.
  const command = { event, expectedSequence, historyChecked: true as const,
    deadline: checked.deadline, checkAccess };
  const result = await store.append(command);
  if (result.status !== 'appended' || result.outcome?.kind !== 'appended') {
    throw new Error('Routine send unavailable');
  }
}

/** Check credential custody and bind the approved version to this release. */
async function checkCompanyCredentialForSend(store: Arguments[0], worker: Arguments[1],
  checked: Awaited<ReturnType<typeof readRoutineActivation>>,
  admission: Parameters<typeof stopUnconfirmedRoutine>[2], options: SenderOptions) {
  const confirmCompany = options.confirmCompany;
  if (!confirmCompany) {
    throw new Error('Routine company unavailable');
  }
  const configurationDigest = options.configurationDigest;
  const custodyRecordVersion = options.custodyRecordVersion;
  const confirmCredentialUse = options.confirmCredentialUse;
  if (!configurationDigest || !custodyRecordVersion || !confirmCredentialUse) {
    throw new Error('Routine company unavailable');
  }
  await appendRoutineSendCheck(store, worker, checked, confirmCompany,
    configurationDigest, custodyRecordVersion, 'routine.run_send_authorised');
  /** Request a stop when the credential is no longer the one checked for this run. */
  async function stopChangedCredential() {
    await stopUnconfirmedRoutine(store, worker.silo, admission, 'credential_changed');
  }
  try {
    await checked.fresh();
    // Repeat the company check after the saved authorisation. Its account, tool,
    // grants or OAuth settings may have changed before the turn is released.
    await confirmCompany();
    await checked.fresh();
  } catch {
    // A changed credential can also fail the usual post-save access check.
    try {
      await confirmCredentialUse(custodyRecordVersion);
    } catch {
      await stopChangedCredential();
      return false;
    }
    throw new Error('Routine send unavailable');
  }
  let usedVersion: string;
  try {
    // Read custody after authorisation, then check access again before sending.
    usedVersion = await confirmCredentialUse(custodyRecordVersion);
    if (usedVersion !== custodyRecordVersion) {
      throw new Error('Routine credential changed');
    }
  } catch {
    await stopChangedCredential();
    return false;
  }
  // Authorise the send at this conditional append's event-log position.
  // A later Stop is handled by the bridge for a turn that is already running.
  await appendRoutineSendCheck(store, worker, checked, confirmCompany,
    configurationDigest, custodyRecordVersion, 'routine.run_send_release_authorised');
  return usedVersion;
}

// Keep this internal switch off until company calls, lifecycle Stop and Ask are connected.
/** Prepare a sender that can spend its live admission on one delivery attempt. */
export function createRoutineSender(options: SenderOptions,
  ...supplied: Arguments) {
  const [store, worker, raw, selection, senderAttemptId] = supplied;
  const confirmCompany = options.confirmCompany;
  const checkedWorker = companyCheckedWorker(worker, confirmCompany);
  const args: Arguments = [store, checkedWorker, raw,
    { ...selection }, senderAttemptId];
  const enabled = options.enabled === true && options.replay !== true;
  let used = false;
  let awaitingStart = false;
  /** Claim the attempt, authorise release and await the matching start on the socket. */
  async function send(wake: () => Promise<Link>, signal?: AbortSignal) {
    const unknown = { status: 'unknown' as const };
    if (!enabled || used) return unknown;
    used = true;
    let link: Link | undefined;
    let admitted: Awaited<ReturnType<typeof claimRoutineActivation>> | undefined;
    let sent = false;
    try {
      args[2] = structuredClone(raw);
      admitted = await claimRoutineActivation(...args);
      if (!admitted.published) return unknown;
      link = await wake();
      const checked = await readRoutineActivation(...args);
      const run = checked.run;
      if (link.computerId !== args[3].computerId ||
          link.assistantId !== run.definition.assistantId) return unknown;
      const bytes = routineTurnBytes(checked, args[3]);
      await checked.fresh();
      const admission = { routineId: admitted.run.routineId,
        eventId: admitted.receipt.eventId, position: admitted.receipt.position };
      const releasedVersion = await checkCompanyCredentialForSend(store, checkedWorker,
        checked, admission, options);
      // Use the version checked before the release append authorised this send.
      if (!releasedVersion || releasedVersion !== options.custodyRecordVersion ||
          performance.now() >= checked.deadline) return unknown;
      if (link.socket.readyState !== link.socket.OPEN) return unknown;
      // Consume this live authority before the transport can lose its reply.
      awaitingStart = true;
      // Treat a missing transport reply as a possible delivery.
      sent = true;
      const accepted = await sendRoutineTurn(link, bytes, checked.turnId, checkStart,
        args[1], signal);
      if (!accepted) {
        return await unconfirmedDelivery(store, worker.silo, admitted, sent);
      }
      return { status: 'sent' as const };
    } catch {
      return await unconfirmedDelivery(store, worker.silo, admitted, sent);
    } finally {
      awaitingStart = false;
      if (link && admitted && !sent) {
        cancelRoutineThread(link.socket, admitted.turnId, admitted.run.conversationId);
      }
    }
  }
  /** Accept only the expected restricted turn and return its payer and access checks. */
  async function checkStart(report: Start) {
    if (!awaitingStart) throw new Error('Routine start unavailable');
    awaitingStart = false;
    try {
      const checked = await readRoutineActivation(...args);
      if (report.conversationId !== checked.receipt.conversationId ||
          report.turnId !== checked.turnId || report.messageId !== checked.messageId ||
          report.rootId !== checked.rootId || report.senderAttemptId !== checked.senderAttemptId ||
          report.threadId !== args[3].threadId || report.executionMode !== 'restricted') {
        throw new Error('Routine start unavailable');
      }
      await confirmCompany?.();
      /** Recheck the run and company account while accepting the start. */
      async function fresh() {
        await checked.fresh();
        await confirmCompany?.();
      }
      /** Verify the saved start and current company authority before confirming it. */
      async function confirmStarted(started: Parameters<typeof checked.confirmStarted>[0]) {
        await checked.confirmStarted(started);
        await confirmCompany?.();
      }
      return { payer: checked.run.definition.payingGroupId, fresh,
        deadline: checked.deadline, provider: checked.provider, confirmStarted };
    } catch {
      throw new Error('Routine start unavailable');
    }
  }
  return { send };
}

/** Send the turn on the live link and confirm the start before cancellation. */
async function sendRoutineTurn(link: Link, bytes: string, turnId: string,
  check: Parameters<Link['bindRoutineStart']>[1], worker: Arguments[1], signal?: AbortSignal) {
  if (signal?.aborted) {
    return false;
  }
  const completion = link.bindRoutineStart(turnId, check, worker.checkCurrent, signal);
  try {
    link.socket.send(bytes);
    const accepted = await completion.pending;
    if (!accepted || signal?.aborted) {
      return false;
    }
    const current = await worker.checkCurrent(performance.now() + 1000);
    return current && !signal?.aborted && link.socket.readyState === link.socket.OPEN;
  } finally {
    completion.cancel();
  }
}

/** Treat possible delivery as uncertain and request a stop if the send was attempted. */
async function unconfirmedDelivery(store: Arguments[0], silo: string,
  admitted: Awaited<ReturnType<typeof claimRoutineActivation>> | undefined, sent: boolean) {
  const unknown = { status: 'unknown' as const };
  if (admitted && sent) {
    const admission = { routineId: admitted.run.routineId,
      eventId: admitted.receipt.eventId, position: admitted.receipt.position };
    try {
      await stopUnconfirmedRoutine(store, silo, admission);
    } catch {
      // Retain admission and the occupied run when saving Stop is unavailable.
      return unknown;
    }
  }
  return unknown;
}
