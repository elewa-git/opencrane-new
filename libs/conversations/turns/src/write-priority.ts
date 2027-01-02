/** @file Give Stop priority over new reports for the same conversation and store. */

/** Name the two operations that can compete to record the end of a turn. */
export const ChatWriteKind = {
  /** Give a member's Stop request the next chance to save after active reports. */
  Stop: 'stop',
  /** Let a Computer report proceed once earlier Stop requests finish. */
  Report: 'report',
} as const;

type WriteKind = typeof ChatWriteKind[keyof typeof ChatWriteKind];
type ActiveWrites = Set<Promise<void>>;
type Conversations = Map<string, ActiveWrites>;
type Pending = WeakMap<object, Conversations>;

const stops: Pending = new WeakMap<object, Conversations>();
const reports: Pending = new WeakMap<object, Conversations>();

/** Find active writes without creating an entry for a conversation that has none. */
function activeWrites(pending: Pending, store: object, subject: string)
{
  const subjects = pending.get(store);
  return subjects?.get(subject);
}

/** Keep active writes separate for each store and conversation. */
function pendingWrites(pending: Pending, store: object, subject: string)
{
  let subjects = pending.get(store);
  if (!subjects) {
    subjects = new Map<string, ActiveWrites>();
    pending.set(store, subjects);
  }
  let writes = subjects.get(subject);
  if (!writes) {
    writes = new Set<Promise<void>>();
    subjects.set(subject, writes);
  }
  return { subjects, writes };
}

/** Let Stop follow active writes and go ahead of reports still waiting to append. */
export async function chatWrite<Result>(
  store: object, subject: string, kind: WriteKind, save: () => Promise<Result>,
): Promise<Result>
{
  if (kind === ChatWriteKind.Report) {
    let waiting = activeWrites(stops, store, subject);
    while (waiting?.size) {
      await Promise.all(waiting);
      waiting = activeWrites(stops, store, subject);
    }
  }
  const pending = kind === ChatWriteKind.Stop ? stops : reports;
  const { subjects, writes } = pendingWrites(pending, store, subject);
  const finished = Promise.withResolvers<void>();
  writes.add(finished.promise);
  try {
    // Wait only for reports already saving. Later reports wait for this Stop.
    const activeReports = activeWrites(reports, store, subject);
    if (kind === ChatWriteKind.Stop && activeReports)
      await Promise.all(activeReports);
    return await save();
  } finally {
    writes.delete(finished.promise);
    if (writes.size === 0)
      subjects.delete(subject);
    finished.resolve();
  }
}
