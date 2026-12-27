/** @file Match the saved desktop session to the Computer, requester and lease in a command. */
import { computerSummary, type ComputerControl, type ComputerSummary } from '@opencrane/auth/computer-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary } from '@opencrane/event-store/stream-summary';

import { readyIdentity } from './commands.ts';
import type { Return } from './lease.types.ts';

/** Keep a stable copy of the control state and its event position for this check. */
function take(summary: ComputerSummary, sequence: number) {
  return { control: structuredClone(summary.control), lifecycle: summary.lifecycle, sequence };
}
/** Read the computer summary within a bounded time before acting on its lease. */
export async function current(store: EventStore, silo: string, assistantId: string) {
  const deadline = performance.now() + 10_000;
  return readStreamSummary(store, silo, `computer-${assistantId}`,
    computerSummary, deadline, take);
}
/** Refuse control when the saved lease state cannot be verified. */
export function checkedControl(control: ComputerControl | undefined):
  Exclude<ComputerControl, { phase: 'unverified' }> {
  if (!control || control.phase === 'unverified') throw new Error('Control conflict');
  return control;
}
/** Bind each command to the same requester, chat, computer and lease. */
export function sameOwner(control: Pick<Return, 'assistantId' | 'computerId' | 'generation' |
  'podUid' | 'conversationId' | 'requesterId' | 'requesterEventId' | 'takeoverId' |
  'leaseId'>, input: Return) {
  return control.assistantId === input.assistantId && control.computerId === input.computerId
    && control.generation === input.generation && control.podUid === input.podUid
    && control.conversationId === input.conversationId
    && control.requesterId === input.requesterId
    && control.requesterEventId === input.requesterEventId
    && control.takeoverId === input.takeoverId && control.leaseId === input.leaseId;
}
/** Require the same ready computer generation and Pod that the requester saw. */
export function validReady(facts: Awaited<ReturnType<typeof current>>, input: Return) {
  const ready = facts.lifecycle;
  if (ready?.event.type !== 'computer.ready') throw new Error('Computer unavailable');
  const data = readyIdentity.parse(ready.event.data);
  if (data.assistantId !== input.assistantId || data.computerId !== input.computerId
    || data.generation !== input.generation || data.podUid !== input.podUid) {
    throw new Error('Computer conflict');
  }
}
