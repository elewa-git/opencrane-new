/**
 * @file Keep small summaries of event streams in memory and add only new events to them.
 *
 * Access checks and commands use these on every request. Each summary can be rebuilt from the log,
 * so dropping one loses nothing.
 */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { debuglog } from 'node:util';
import { readBeforeDeadline, type EventStore } from '@opencrane/event-store/jetstream';

/** Define one summary and how it grows. Each kind needs its own name and one shape. */
export interface SummaryKind<Summary> {
  /** Separate this kind from others. Reusing a name for another shape would mix their facts. */
  name: string;
  /** Hold at most this many streams, dropping the least recently used. */
  keep: number;
  /** Include both closing formats in one conversation activity read. */
  includeConversationCloses?: true;
  /** Limit the total size of cached streams of this kind, as well as their count. */
  budget?: {
    /** Give the total allowed, in the same unit that size returns. */
    limit: number;
    /** Measure one summary. The unit can be bytes or a count of entries. */
    size(summary: Summary): number;
  };
  /** Start a new summary before any event is read. */
  empty(): Summary;
  /** Check each row before changing the summary; leave it unchanged on error. */
  add(summary: Summary, row: StoredEvent): void;
}

/** Report an event from another silo, so callers can refuse without revealing it. */
export class WrongSiloError extends Error {
  /** Give the error a name that survives logging. */
  constructor() {
    super('Stream silo mismatch');
    this.name = 'WrongSiloError';
  }
}

interface Entry<Summary> {
  summary: Summary;
  sequence: number;
  queue: Promise<void>;
  size: number;
}

type KindEntries = Map<string, Entry<unknown>>;
const stores = new WeakMap<object, Map<string, KindEntries>>();
const logRebuild = debuglog('opencrane-summary');

/** Give each store and kind of summary its own saved entries. */
function entriesFor(store: object, name: string): KindEntries {
  let kinds = stores.get(store);
  if (!kinds) {
    kinds = new Map();
    stores.set(store, kinds);
  }
  let entries = kinds.get(name);
  if (!entries) {
    entries = new Map();
    kinds.set(name, entries);
  }
  return entries;
}

/** Find or start the summary for one stream and mark it as the most recently used. */
function entryFor<Summary>(store: object, silo: string, subject: string,
  kind: SummaryKind<Summary>): Entry<Summary> {
  const entries = entriesFor(store, kind.name);
  const key = JSON.stringify([silo, subject]);
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Each kind name has one summary shape.
  let entry = entries.get(key) as Entry<Summary> | undefined;
  if (!entry) {
    entry = { summary: kind.empty(), sequence: 0, queue: Promise.resolve(), size: 0 };
  }
  // Move this entry to the end; the first key is then the least recently used.
  entries.delete(key);
  entries.set(key, entry);
  while (entries.size > kind.keep) {
    const keys = entries.keys();
    const oldest = keys.next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
  return entry;
}

/** Drop old summaries when this kind holds more than its size limit. */
function applyBudget<Summary>(store: object, kind: SummaryKind<Summary>, entry: Entry<Summary>) {
  if (!kind.budget) return;
  entry.size = kind.budget.size(entry.summary);
  const entries = entriesFor(store, kind.name);
  if (entry.size > kind.budget.limit) {
      // Drop this entry alone; removing others cannot make it smaller.
    for (const [key, cached] of entries) {
      if (cached === entry) {
        entries.delete(key);
      }
    }
    return;
  }
  let retainedSize = 0;
  for (const cached of entries.values()) retainedSize += cached.size;
  for (const [key, cached] of entries) {
    if (retainedSize <= kind.budget.limit) break;
    entries.delete(key);
    retainedSize -= cached.size;
  }
}

/** Let the next read start even when this one fails. */
function finished(): void {
  // Always release the queue, and let the caller receive the original error.
}

/**
 * Bring the summary up to date and return the facts chosen by the caller. Reads of the same stream
 * wait their turn. A caller that runs out of time is refused, while the catch-up may continue for
 * the next one.
 */
export function readStreamSummary<Summary, Result>(
  store: Pick<EventStore, 'readStream' | 'clock'>, silo: string, subject: string,
  kind: SummaryKind<Summary>, deadline: number,
  take: (summary: Summary, sequence: number) => Result,
): Promise<Result> {
  const entry = entryFor(store, silo, subject, kind);
  /** Read the events saved since the last call and add them to the summary. */
  async function catchUp() {
    if (entry.sequence === 0) {
      logRebuild('Rebuilding %s summary for %s in silo %s', kind.name, subject, silo);
    }
    const catchUpDeadline = Math.max(deadline, store.clock.now() + 10_000);
    const rows = store.readStream(subject, entry.sequence + 1, catchUpDeadline,
      kind.includeConversationCloses);
    try {
      for await (const row of rows) {
        if (row.event.silo !== silo) throw new WrongSiloError();
        kind.add(entry.summary, row);
        entry.sequence = row.sequence;
      }
      // Copy facts only after this read reaches the head, in the same queue slot.
      return take(entry.summary, entry.sequence);
    } finally {
      // Drop whole summaries, even after a partial read, so refusal facts stay together.
      applyBudget(store, kind, entry);
    }
  }
  const result = entry.queue.then(catchUp);
  entry.queue = result.then(finished, finished);
  if (deadline === Infinity) return result;
  /** Return the facts already chosen by the caller. */
  function readResult() {
    return result;
  }
  return readBeforeDeadline(readResult, deadline, undefined, store.clock);
}

/** Inspect a prefix that has reached the requested position without starting another read. */
export function peekStreamSummary<Summary>(
  store: object, silo: string, subject: string, kind: SummaryKind<Summary>,
  through: number,
): { summary: Summary; sequence: number } | undefined {
  const key = JSON.stringify([silo, subject]);
  const entries = stores.get(store)?.get(kind.name);
  // Each kind name owns one summary shape, as in entryFor.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Match entryFor's kind lookup.
  const entry = entries?.get(key) as Entry<Summary> | undefined;
  if (!entry || entry.sequence < through) {
    return undefined;
  }
  return { summary: entry.summary, sequence: entry.sequence };
}
