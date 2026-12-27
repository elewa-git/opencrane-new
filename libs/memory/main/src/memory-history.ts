/** @file Reuse saved events between scope checks while keeping permission decisions separate. */

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import { measureMemoryStep, memoryHistoryStep } from '@opencrane/memory-operations/timing';

type HistoryReader = Parameters<typeof readStreamSummary>[0];
const retainedStreams = 64;
const historyBudgetBytes = 72 * 1_024 * 1_024;
const conversationStreamPrefix = 'conversation-';

type History = { rows: StoredEvent[]; bytes: number };

/** Start each stream without events or retained bytes. */
function emptyHistory(): History
{
  return { rows: [], bytes: 0 };
}

/** Charge the full saved row against the history budget. */
function addHistory(summary: History, row: StoredEvent)
{
  const encoded = JSON.stringify(row);
  const bytes = Buffer.byteLength(encoded);
  summary.rows.push(row);
  summary.bytes += bytes;
}

/** Report the space held by this stream when the reader chooses what to keep. */
function historySize(summary: History)
{
  return summary.bytes;
}

const memoryHistorySummary: SummaryKind<History> = {
  name: 'memory-history', keep: retainedStreams, empty: emptyHistory, add: addHistory,
  budget: { limit: historyBudgetBytes, size: historySize },
};

/** Give callers their own copy so a change cannot affect the next check. */
function copyHistory(summary: History)
{
  return structuredClone(summary.rows);
}

// Retain saved events, never permission results. Every use still checks later access changes.
/** Read only access or scope events and check newer events on every use. */
export function memoryHistory(store: HistoryReader,
  subject: string, silo: string, deadline = Infinity)
{
  if (subject.startsWith(conversationStreamPrefix)) {
    throw new Error('Memory history requires an access or scope stream');
  }
  /** Use the original deadline even if the stream is already in memory. */
  function read()
  {
    return readStreamSummary(store, silo, subject, memoryHistorySummary, deadline, copyHistory);
  }
  const step = memoryHistoryStep(subject);
  return measureMemoryStep(step, read);
}

/** Keep only events visible at the position used to check this request. */
export async function memoryHistoryAt(store: EventStore, silo: string,
  subject: string, head: number, deadline: number)
{
  const rows = await memoryHistory(store, subject, silo, deadline);
  /** Exclude changes made after the supplied position. */
  function atPosition(row: StoredEvent)
  {
    return row.sequence <= head;
  }
  return rows.filter(atPosition);
}
