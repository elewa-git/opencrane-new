/** @file Tie a routine’s budget allowance to its private session and Computer thread. */
import { isDeepStrictEqual } from 'node:util';

import { sha256Hex } from '@opencrane/events-digest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { isComputerLifecycle } from '@opencrane/events-computers/lifecycle';
import {
  computerTurnStartedDataSchema,
  computerTurnClosedDataSchema,
} from '@opencrane/events-computers-turns';
import { providerTurnAdmission } from '@opencrane/models-providers-turns';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import { priceTableId } from '@opencrane/models-pricing';
import { loadRootPreparation, requireRootComputer, rootPreparationModel }
  from '@opencrane/conversations-children-requests/root';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';

import type { RoutineSelection } from '../execution.types.ts';
import { loadRoutineInput } from './routine-input.ts';
import { RoutineReply } from '../choices.ts';

const initialAllowanceCents = 1_000;
const rootRefused = 'Routine root refused';

type Arguments = Parameters<typeof loadRoutineInput>;
type Selection = Parameters<typeof requireRootComputer>[2];
const inputChangeTypes: readonly string[] = [
  ConversationEventType.Created,
  ConversationEventType.Closed,
  ConversationEventType.MessagePosted,
];

/** Detect a changed Computer or thread while permitting this caller’s recorded start. */
function changesComputerPreparation(row: StoredEvent, selected: Selection,
  started?: StoredEvent)
{
  // Exempt only the exact start just saved by this caller, never other work on its thread.
  if (started && isDeepStrictEqual(row, started))
    return false;
  const event = row.event;
  const type = event.type;
  if (isComputerLifecycle(type) || type.startsWith('takeover.')) {
    return true;
  }
  if (type !== ComputerTurnEventType.Started && type !== ComputerTurnEventType.Closed) {
    return false;
  }
  const schema = type === ComputerTurnEventType.Started
    ? computerTurnStartedDataSchema : computerTurnClosedDataSchema;
  const turn = schema.parse(event.data);
  return turn.threadId === selected.threadId;
}

type ComputerCheck = {
  selected: Selection;
  started: StoredEvent | undefined;
};

/** Read later Computer events and reject any change that invalidates preparation. */
async function checkComputerChanges(store: Arguments[0], assistantId: string,
  position: number, computer: ComputerCheck, deadline: number)
{
  const { selected, started } = computer;
  for await (const row of store.readStream(`computer-${assistantId}`, position + 1, deadline)) {
    if (changesComputerPreparation(row, selected, started)) {
      throw new Error(rootRefused);
    }
    position = row.sequence;
  }
  return position;
}

// Accept computer and thread choices only from trusted preparation, never a public request.
/** Ask the budget owner to reserve the allowance and recheck the run before replying. */
export async function allocateRoutineRoot(store: Arguments[0], worker: Arguments[1],
  raw: Arguments[2], actor: BudgetActor, allocation: RoutineSelection)
{
  try {
    return await allocate(store, worker, raw, actor, allocation);
  } catch {
    throw new Error(rootRefused);
  }
}

/** Attach the routine’s allowance to its prepared run and return a receipt after validation. */
async function allocate(store: Arguments[0], worker: Arguments[1],
  raw: Arguments[2], actor: BudgetActor, allocation: RoutineSelection)
{
  const { selection, confirmCompany } = allocation;
  if (actor.store !== store || actor.silo !== worker.silo) {
    throw new Error(rootRefused);
  }
  const checked = await loadRoutineRootPreparation(store, worker, raw, selection);
  const { binding, deadline, run } = checked;
  /** Recheck company access and keep the original allowance when a queued retry runs. */
  async function confirmAllocation()
  {
    await checked.confirmPreparation();
    // Check company access after native preparation and before recording the allowance.
    await confirmCompany?.();
    // Recover the immutable amount from the actor's serial queue.
    for (const root of actor.state.roots) {
      if (root.conversationId === run.conversationId && root.turnId === run.turnId) {
        binding.allowanceCents = root.allowanceCents;
      }
    }
  }
  const root = await actor.setRootAllowance(binding, confirmAllocation, deadline);
  await checked.confirmReceipt();
  return { status: RoutineReply.Confirmed, occurrenceId: run.occurrenceId,
    conversationId: run.conversationId, rootId: root.rootId, allowanceCents: root.allowanceCents,
    startBy: run.startBy, executionAvailable: false as const };
}

/** Bind the run to a computer and provider and supply checks for changes before activation. */
export async function loadRoutineRootPreparation(store: Arguments[0], worker: Arguments[1],
  raw: Arguments[2], selection: Selection, allowActivation = false)
{
  const selected = { threadId: selection.threadId, computerId: selection.computerId,
    generation: selection.generation };
  const input = await loadRoutineInput(store, worker, raw, allowActivation);
  const { preparation, previous, rows } = input;
  if (!previous) {
    throw new Error(rootRefused);
  }
  const run = preparation.run;
  const assistantId = run.definition.assistantId;
  const options = { store, silo: worker.silo };
  const assistant = { assistantId };
  const prepared = await loadRootPreparation(options, assistant, selected);
  const computerBinding = { assistantId, createdBy: run.definition.ownerId,
    childConversationId: run.conversationId, firstInputId: run.turnId };
  requireRootComputer(prepared, computerBinding, selected);
  const admission = prepared.admission;
  const model = rootPreparationModel(admission);
  const fingerprintFields = [run, rows[0], previous, admission.enabled, admission.choice,
    model, priceTableId];
  const fingerprint = JSON.stringify(fingerprintFields);
  const preparationDigest = sha256Hex(fingerprint);
  const binding = { requesterId: run.definition.ownerId, conversationId: run.conversationId,
    turnId: run.turnId, assistantId, payingGroupId: run.definition.payingGroupId,
    ...selected, allowanceCents: initialAllowanceCents, preparationDigest };
  // Complete all growing histories before starting the original two-second access check.
  const deadline = await preparation.checkAccess();
  await preparation.checkModel(model, rows);
  let position = rows.at(-1)!.sequence;
  let computerPosition = prepared.computer.sequence;
  /** Recheck access, private input, Computer and model choice for the selected run. */
  async function confirmPreparation(started?: StoredEvent)
  {
    await preparation.checkOwner();
    const current = await providerTurnAdmission(store, worker.silo, assistantId, deadline);
    if (current.enabled !== admission.enabled || current.draining !== admission.draining ||
        !isDeepStrictEqual(current.choice, admission.choice)) {
      throw new Error(rootRefused);
    }
    const computer = { selected, started };
    computerPosition = await checkComputerChanges(store, assistantId,
      computerPosition, computer, deadline);
    // Reject later input or closure while allowing unrelated chat activity.
    for await (const row of store.readStream(`conversation-${run.conversationId}`,
      position + 1, deadline)) {
      if (inputChangeTypes.includes(row.event.type)) {
        throw new Error(rootRefused);
      }
      position = row.sequence;
    }
    await preparation.checkCurrent();
    input.verify(previous!);
  }
  const receiptSubjects = preparation.accessSubjects();
  const preparationPositions = new Map<string, number>([
    [`routine-${run.routineId}`, preparation.position],
    [`conversation-${run.conversationId}`, position],
    [`computer-${assistantId}`, computerPosition],
  ]);
  let preparationChangePosition = 0;
  /** Determine whether a new event could invalidate the prepared session or thread. */
  function changesPreparation(subject: string, row: StoredEvent, started?: StoredEvent)
  {
    if (subject === `computer-${assistantId}`) {
      return changesComputerPreparation(row, selected, started);
    }
    if (subject === `conversation-${run.conversationId}`) {
      return inputChangeTypes.includes(row.event.type);
    }
    return true;
  }
  /** Capture the latest position of one stream used to confirm the allocation. */
  async function readReceiptSubject(subject: string)
  {
    return store.head(subject, deadline);
  }
  /** Read current access, preparation and provider details for the selected assistant. */
  async function receiptState(started?: StoredEvent)
  {
    // Read only new preparation events. Keep growing histories out of the access watch.
    for (const [subject, position] of preparationPositions) {
      for await (const row of store.readStream(subject, position + 1, deadline)) {
        preparationPositions.set(subject, row.sequence);
        if (changesPreparation(subject, row, started)) {
          preparationChangePosition = Math.max(preparationChangePosition, row.sequence);
        }
      }
    }
    const reads = receiptSubjects.map(readReceiptSubject);
    const positions = await Promise.all(reads);
    const current = await providerTurnAdmission(store, worker.silo, assistantId, deadline);
    // Compare this assistant's choice and mode, not other calls' spending or provider choices.
    return { positions, preparationChangePosition,
      enabled: current.enabled, draining: current.draining, choice: current.choice };
  }
  /** Confirm an unchanged allocation before the original access deadline expires. */
  async function confirmReceipt()
  {
    // Repeat only for changes to this allocation's access, preparation or provider settings.
    // Keep every pass within the original access deadline.
    let before: Awaited<ReturnType<typeof receiptState>>;
    let after: Awaited<ReturnType<typeof receiptState>>;
    do {
      before = await receiptState();
      await confirmPreparation();
      after = await receiptState();
    } while (!isDeepStrictEqual(before, after));
  }
  return { preparation, binding, run, deadline, provider: admission,
    confirmPreparation, confirmReceipt, receiptState };
}
