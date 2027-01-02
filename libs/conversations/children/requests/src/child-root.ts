/**
 * @file Reserve the spending allowance for a side conversation before its assistant starts work.
 *
 * The computer start calls this with a thread the server prepared. Provider, computer and access
 * are checked again before the money is set aside.
 */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { computerSummary } from '@opencrane/auth-computers/summary';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import { modelForTask } from '@opencrane/models-routing';
import { providerTurnAdmission } from '@opencrane/models-providers-turns';
import { isActiveModel } from '@opencrane/models-pricing';
import { currentAuthority } from '@opencrane/authz-checks/authority';
import { checkedChildActivation } from './child-activation.ts';
import { ChildRequestChanged } from './child-request-refusals.logic.ts';

import type {
  ChildBudget, ChildRequestInput, ChildRequestOptions as Options,
} from './child-requests.types.ts';

type Selection = { threadId: string; computerId: string; generation: number };
type Admission = Awaited<ReturnType<typeof providerTurnAdmission>>;
const assistantInput = z.object({ assistantId: chatIdSchema });
const readyComputer = z.object({
  assistantId: chatIdSchema, computerId: z.string().min(1), generation: z.int().positive(),
});

/** Load the saved model choice and computer details before the short access check. */
export async function loadRootPreparation<Source>(options: Pick<Options, 'store' | 'silo'>,
  value: Source, selected: Selection) {
  const parsed = assistantInput.safeParse(value);
  if (!parsed.success) {
    throw new ChildRequestChanged('Child request unavailable');
  }
  const assistantId = parsed.data.assistantId;
  const deadline = performance.now() + 10_000;
  const admission = await providerTurnAdmission(options.store, options.silo, assistantId, deadline);
  /** Keep the selected thread and the position used to check the computer. */
  function takeComputer(summary: ComputerSummary, sequence: number) {
    const thread = summary.threads.get(selected.threadId);
    return { lifecycle: summary.lifecycle, control: summary.control,
      thread: structuredClone(thread), sequence };
  }
  const computer = await readStreamSummary(options.store, options.silo,
    `computer-${assistantId}`, computerSummary, deadline, takeComputer);
  return { assistantId, admission, computer };
}

/** Choose the managed chat model for child work and refuse paused or draining providers. */
export function rootPreparationModel(admission: Admission) {
  if (admission.draining) {
    throw new ChildRequestChanged('Child provider unavailable');
  }
  // Keep the ordinary task choice only while managed provider calls are disabled.
  if (!admission.enabled) {
    return modelForTask('chat_turn');
  }
  if (!admission.choice || admission.choice.state === 'paused' ||
      !isActiveModel(admission.choice.model)) {
    throw new ChildRequestChanged('Child provider unavailable');
  }
  return admission.choice.model;
}

/** Reject a replaced computer or a thread already used for another request. */
export function requireRootComputer(prepared: Awaited<ReturnType<typeof loadRootPreparation>>,
  saved: Pick<ChildRequest, 'assistantId' | 'createdBy' | 'childConversationId' | 'firstInputId'>,
  selected: Selection) {
  const { computer, assistantId } = prepared;
  const ready = readyComputer.safeParse(computer.lifecycle?.event.data);
  if (assistantId !== saved.assistantId || computer.control ||
      computer.lifecycle?.event.type !== 'computer.ready' || !ready.success ||
      ready.data.assistantId !== assistantId || ready.data.computerId !== selected.computerId ||
      ready.data.generation !== selected.generation) {
    throw new ChildRequestChanged('Child computer changed');
  }
  if (!computer.thread) {
    return;
  }
  const owner = JSON.stringify([saved.createdBy, saved.childConversationId]);
  for (const recordedOwner of computer.thread.owners) {
    if (recordedOwner !== owner) {
      throw new ChildRequestChanged('Child thread unavailable');
    }
  }
  for (const turnId of computer.thread.startedTurnIds) {
    if (turnId !== saved.firstInputId) {
      throw new ChildRequestChanged('Child thread unavailable');
    }
  }
}

/**
 * Allocate the child allowance using the saved payer and a server-prepared thread.
 * The restricted thread must never come from HTTP input.
 */
export async function allocateChildRoot(options: Options, actor: ChildBudget, memberId: string,
  value: ChildRequestInput, attempt: number, selection: Selection) {
  if (actor.silo !== options.silo || actor.store !== options.store) {
    throw new ChildRequestChanged('Child allocation unavailable');
  }
  const selected = { ...selection };
  let prepared: Awaited<ReturnType<typeof loadRootPreparation>> | ChildRequestChanged;
  try {
    prepared = await loadRootPreparation(options, value, selected);
  } catch (cause) {
    prepared = new ChildRequestChanged('Child preparation unavailable', { cause });
  }
  // Check current access before reporting failed preparation as well as after successful reads.
  const checked = await checkedChildActivation(options, memberId, value, attempt);
  if (!checked.activated) {
    throw new ChildRequestChanged('Child activation unavailable');
  }
  if (prepared instanceof ChildRequestChanged) throw prepared;
  const { intent, fresh, rows, confirmAccess } = checked;
  const saved = intent.data;
  requireRootComputer(prepared, saved, selected);
  const admission = prepared.admission;
  const computerSequence = prepared.computer.sequence;
  const model = rootPreparationModel(admission);
  await currentAuthority(options.store, options.binding, saved.createdBy, saved.assistantId,
    saved.childConversationId, 'model', model, fresh, rows);
  /** Recheck the provider, computer and activation before recording the allowance. */
  async function confirmPreparation() {
    await fresh();
    const current = await providerTurnAdmission(options.store, options.silo,
      saved.assistantId, fresh.deadline);
    if (current.enabled !== admission.enabled || current.draining !== admission.draining ||
        !isDeepStrictEqual(current.choice, admission.choice)) {
      throw new ChildRequestChanged('Child provider changed');
    }
    const sequence = await options.store.head(`computer-${saved.assistantId}`, fresh.deadline);
    if (sequence !== computerSequence) {
      throw new ChildRequestChanged('Child computer changed');
    }
    await confirmAccess();
  }
  const binding = { requesterId: saved.createdBy, conversationId: saved.childConversationId,
    turnId: saved.firstInputId, assistantId: saved.assistantId, payingGroupId: saved.payingGroupId,
    allowanceCents: saved.allowanceBoundCents, threadId: selected.threadId,
    computerId: selected.computerId, generation: selected.generation };
  return actor.setRootAllowance(binding, confirmPreparation, fresh.deadline);
}
