import { measureMemoryStep, memoryHistoryStep } from './memory-timing.ts';
import { readStreamSummary, type EventStore, type StoredEvent,
  type SummaryKind } from '@opencrane/event-store';

type History = { rows: StoredEvent[]; bytes: number };

function emptyHistory(): History {
  return { rows: [], bytes: 0 };
}
function addHistory(summary: History, row: StoredEvent) {
  const bytes = Buffer.byteLength(JSON.stringify(row));
  summary.rows.push(row);
  summary.bytes += bytes;
}
function historySize(summary: History) {
  return summary.bytes;
}
const memoryHistorySummary: SummaryKind<History> = {
  name: 'memory-history', keep: 64, empty: emptyHistory, add: addHistory,
  budget: { limit: 72 * 1024 * 1024, size: historySize },
};
function copyHistory(summary: History) {
  return structuredClone(summary.rows);
}

// Retain saved events, never permission results. Every use still checks later access changes.
export function memoryHistory(store: Pick<EventStore, 'readStream' | 'clock'>,
  subject: string, silo: string, deadline = Infinity) {
  if (subject.startsWith('conversation-')) {
    throw new Error('Memory history requires an access or scope stream');
  }
  function read() {
    return readStreamSummary(store, silo, subject, memoryHistorySummary, deadline, copyHistory);
  }
  return measureMemoryStep(memoryHistoryStep(subject), read);
}

export async function memoryHistoryAt(store: EventStore, silo: string,
  subject: string, head: number, deadline: number) {
  const rows = await memoryHistory(store, subject, silo, deadline);
  function atPosition(row: StoredEvent) {
    return row.sequence <= head;
  }
  return rows.filter(atPosition);
}
