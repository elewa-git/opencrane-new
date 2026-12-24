/** @file Give Stop priority over new reports for the same conversation and store. */

/** Name the two operations that can compete to record the end of a turn. */
export const ChatWriteKind = {
  /** Give a member's Stop request the next chance to save after active reports. */
  Stop: 'stop',
  /** Let a Computer report proceed once earlier Stop requests finish. */
  Report: 'report',
} as const;

type WriteKind = typeof ChatWriteKind[keyof typeof ChatWriteKind];
type Pending = WeakMap<object, Map<string, Set<Promise<void>>>>;
const stops: Pending = new WeakMap<object, Map<string, Set<Promise<void>>>>();
const reports: Pending = new WeakMap<object, Map<string, Set<Promise<void>>>>();

/** Track pending appends independently for each store and conversation. */
function pendingWrites(pending: Pending, store: object, subject: string) {
  let subjects = pending.get(store);
  if (!subjects) {
    subjects = new Map<string, Set<Promise<void>>>();
    pending.set(store, subjects);
  }
  let writes = subjects.get(subject);
  if (!writes) {
    writes = new Set();
    subjects.set(subject, writes);
  }
  return writes;
}

/** Let Stop follow active writes and go ahead of reports still waiting to append. */
export async function chatWrite<Result>(store: object, subject: string,
  kind: WriteKind, save: () => Promise<Result>): Promise<Result> {
  if (kind === ChatWriteKind.Report) {
    while (stops.get(store)?.get(subject)?.size) {
      await Promise.all(stops.get(store)!.get(subject)!);
    }
  }
  const pending = kind === ChatWriteKind.Stop ? stops : reports;
  const writes = pendingWrites(pending, store, subject);
  const finished = Promise.withResolvers<void>();
  writes.add(finished.promise);
  try {
    // Wait only for report appends already running. Keep queued progress behind Stop.
    const activeReports = reports.get(store)?.get(subject);
    if (kind === ChatWriteKind.Stop && activeReports) await Promise.all(activeReports);
    return await save();
  } finally {
    writes.delete(finished.promise);
    if (writes.size === 0) pending.get(store)!.delete(subject);
    finished.resolve();
  }
}
