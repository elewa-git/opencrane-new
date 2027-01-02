/** @file Match the saved desktop session to the Computer, requester and lease in a command. */
import { computerSummary } from '@opencrane/auth-computers/summary';
import { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import type { ComputerControl } from '@opencrane/auth-computers/models/computer-control';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { computerReady } from '@opencrane/events-computers/lifecycle';

import { readyIdentity } from './commands.ts';
import { ControlFailure, type Return } from './lease.types.ts';

const summaryLimitMs = 10_000;

/** Identify a saved grant or renewal before checking its owner and expiry. */
export function hasWriterPhase(phase: ComputerControl['phase'])
{
  return phase === ComputerControlPhase.Started || phase === ComputerControlPhase.Renewed;
}

/** Keep a stable copy of the control state and its event position for this check. */
function take(summary: ComputerSummary, sequence: number)
{
  return { control: structuredClone(summary.control), lifecycle: summary.lifecycle, sequence };
}

/** Read the computer summary within a bounded time before acting on its lease. */
export async function current(store: EventStore, silo: string, assistantId: string)
{
  const deadline = performance.now() + summaryLimitMs;
  return readStreamSummary(store, silo, `computer-${assistantId}`,
    computerSummary, deadline, take);
}

/** Refuse control when the saved lease state cannot be verified. */
export function checkedControl(control: ComputerControl | undefined):
  Exclude<ComputerControl, { phase: typeof ComputerControlPhase.Unverified }>
{
  if (!control || control.phase === ComputerControlPhase.Unverified)
    throw new Error(ControlFailure.Conflict);
  return control;
}

/** Bind each command to the same requester, chat, computer and lease. */
export function sameOwner(control: Pick<Return, 'assistantId' | 'computerId' | 'generation' |
  'podUid' | 'conversationId' | 'requesterId' | 'requesterEventId' | 'takeoverId' |
  'leaseId'>, input: Return)
{
  return control.assistantId === input.assistantId && control.computerId === input.computerId
    && control.generation === input.generation && control.podUid === input.podUid
    && control.conversationId === input.conversationId
    && control.requesterId === input.requesterId
    && control.requesterEventId === input.requesterEventId
    && control.takeoverId === input.takeoverId && control.leaseId === input.leaseId;
}

/** Require the same ready computer generation and Pod that the requester saw. */
export function validReady(facts: Awaited<ReturnType<typeof current>>, input: Return)
{
  const ready = facts.lifecycle;
  if (ready?.event.type !== computerReady)
    throw new Error(ControlFailure.ComputerUnavailable);
  const data = readyIdentity.parse(ready.event.data);
  if (data.assistantId !== input.assistantId || data.computerId !== input.computerId
    || data.generation !== input.generation || data.podUid !== input.podUid) {
    throw new Error('Computer conflict');
  }
}
