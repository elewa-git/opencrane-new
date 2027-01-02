/** @file Prepare a private Computer thread for a claimed routine run. */
import { routineStartWindowMs } from '../choices.ts';
import type { RoutineComputer } from '../execution.types.ts';
import { cancelRoutineThread } from '../../chat/routines/routine-thread.ts';
import { loadRoutinePreparation, prepareRoutineSession } from './routine-session.ts';
import { prepareRoutineInput } from './routine-input.ts';
import { allocateRoutineRoot } from './routine-root.ts';

type Arguments = Parameters<typeof allocateRoutineRoot>;

// Keep this preparation internal. No worker dispatches automatic routines yet.
/** Save the session, input and allowance, cancelling the thread if a step fails. */
export async function prepareRoutineComputer(store: Arguments[0], worker: Arguments[1],
  raw: Arguments[2], actor: Arguments[3], computer: RoutineComputer)
{
  const { link, generation, confirmCompany } = computer;
  let turnId: string | undefined;
  let conversationId: string | undefined;
  try {
    const input = structuredClone(raw);
    const prepared = await loadRoutinePreparation(store, worker, input);
    const run = prepared.run;
    turnId = run.turnId;
    conversationId = run.conversationId;
    if (link.assistantId !== run.definition.assistantId) {
      throw new Error('Routine computer unavailable');
    }
    await prepared.checkAccess();
    const now = worker.now ?? Date.now;
    const remaining = Date.parse(run.startBy) - now();
    const identity = { id: turnId, conversationId, assistantId: run.definition.assistantId,
      requesterId: run.definition.ownerId,
      expiresAt: Date.now() + Math.min(remaining, routineStartWindowMs) };
    const threadId = await link.prepareRoutineThread(identity);
    const selection = { threadId, computerId: link.computerId, generation };
    // Record only the returned native identity, with fresh checks after native startup.
    await prepareRoutineSession(store, worker, input);
    await prepareRoutineInput(store, worker, input);
    const allocation = { selection, confirmCompany };
    await allocateRoutineRoot(store, worker, input, actor, allocation);
    return selection;
  } catch (cause) {
    if (turnId && conversationId)
      cancelRoutineThread(link.socket, turnId, conversationId);
    throw new Error('Routine computer unavailable', { cause });
  }
}
