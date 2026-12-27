/** @file Rebuild the current Computer, active turns and control requests for access checks. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import {
  computerTurnStartedDataSchema as startDetails, computerTurnClosedDataSchema as closeDetails,
} from '@opencrane/events-computers-turns';
import {
  ComputerTurnEventType, nativeDelegationTask,
} from '@opencrane/events-computers/delegation';
import {
  computerClaimed, computerResumed, isComputerLifecycle,
} from '@opencrane/events-computers/lifecycle';
import type {
  ComputerSummary, ThreadSummary, TurnSummary,
} from './models/computer-summary.model.ts';
import { addComputerControl } from './takeover-history.logic.ts';
import { addClose, addStart } from './turn-history.logic.ts';

const defaultReadMs = 10_000;

const summaryLimit = 64;
const summaryBudgetBytes = 48 * 1024 * 1024;
const turnBytes = 256;
const threadBytes = 768;
const startCommandBytes = 2048;

/** Return a copy of the latest control decision within the access deadline. */
export async function readComputerControl(store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string, assistantId: string, deadline = performance.now() + defaultReadMs)
{
  /** Keep callers from holding a mutable reference to the saved summary. */
  function take(summary: ComputerSummary)
  {
    return structuredClone(summary.control);
  }
  return readStreamSummary(store, silo, `computer-${assistantId}`,
    computerSummary, deadline, take);
}

/** Start with separate indexes for turns and threads before replaying the computer's events. */
function emptyComputer(): ComputerSummary
{
  return { lifecycle: undefined, claim: undefined, grant: undefined,
    turns: new Map<string, TurnSummary>(), threads: new Map<string, ThreadSummary>(),
    startCommandCount: 0 };
}
/** Apply one record without treating a native child task as an access grant. */
function addComputer(summary: ComputerSummary, row: StoredEvent)
{
  const type = row.event.type;
  if (type === ComputerTurnEventType.Started) {
    const details = startDetails.parse(row.event.data);
    // Keep native task records from granting permission to make calls.
    if (details.task === nativeDelegationTask)
      return;
    addStart(summary, row, details);
    return;
  }
  if (type === ComputerTurnEventType.Closed) {
    const details = closeDetails.parse(row.event.data);
    if (details.task === nativeDelegationTask)
      return;
    addClose(summary, row, details);
    return;
  }
  addComputerControl(summary, row);
  if (isComputerLifecycle(type))
    summary.lifecycle = row;
  if (type === computerClaimed)
    summary.claim = row;
  if (type === computerClaimed || type === computerResumed)
    summary.grant = row;
}

/** Rebuild access checks on demand within the memory budget for Computer summaries. */
export const computerSummary: SummaryKind<ComputerSummary> = {
  name: 'computer', keep: summaryLimit, empty: emptyComputer, add: addComputer,
  budget: { limit: summaryBudgetBytes, size: computerSize },
};
/** Estimate retained memory without scanning all previous turns on every read. */
function computerSize(summary: ComputerSummary)
{
  // Allow room above measured UUID costs without scanning old turns on every use.
  return summary.turns.size * turnBytes + summary.threads.size * threadBytes +
    summary.startCommandCount * startCommandBytes;
}
