/**
 * @file Read the event that created an item and check that it has not changed.
 *
 * Conversation and grant checks rely on it. Remembering the position keeps later checks quick.
 */
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Refuse an item whose creation event is missing, changed or of the wrong kind. */
export class FirstEventRefused extends Error {
  /** Give one message for every cause, so callers reveal nothing about the item. */
  constructor() {
    super('Creation history unavailable');
  }
}

/** Name the creation event that the caller expects to find. */
export type FirstEventRead = {
  /** Refuse an event saved for any other silo. */
  silo: string;
  /** Name the item's stream, such as conversation-chat. */
  subject: string;
  /** Name the event type that must come first. */
  type: string;
  /** Stop reading at this time on the store's clock. */
  deadline: number;
  /**
   * Require the only event up to this position to be the creation. Leave it out when the position
   * is not known.
   */
  position?: number;
};

type FirstPosition = { sequence: number; eventId: string };
const positions = new WeakMap<object, Map<string, FirstPosition>>();

/** Give each store its own saved first positions, so stores never share them. */
function firstPositions(store: object) {
  let entries = positions.get(store);
  if (!entries) {
    entries = new Map();
    positions.set(store, entries);
  }
  return entries;
}

/** Save this position as the newest and drop the oldest once 64 are held. */
function remember(entries: Map<string, FirstPosition>, key: string, row: StoredEvent) {
  entries.delete(key);
  const position = { sequence: row.sequence, eventId: row.event.id };
  entries.set(key, position);
  if (entries.size > 64) {
    const keys = entries.keys();
    const oldest = keys.next().value;
    if (oldest !== undefined) {
      entries.delete(oldest);
    }
  }
}

/** Recheck one immutable creation event, using its saved position on later reads. */
export async function readFirstEvent(store: Pick<EventStore, 'readStream'>,
  request: FirstEventRead): Promise<StoredEvent> {
  const entries = firstPositions(store);
  const key = JSON.stringify([request.silo, request.subject]);
  const saved = entries.get(key);
  const through = request.position ?? saved?.sequence;
  const from = saved?.sequence ?? 1;
  let creation: StoredEvent | undefined;
  const rows = store.readStream(request.subject, from, request.deadline, false, through);
  for await (const row of rows) {
    if (creation) {
      throw new FirstEventRefused();
    }
    requireCreation(row, request, saved, through);
    creation = row;
    // Stop after one row when the caller has no indexed upper position.
    if (request.position === undefined) {
      break;
    }
  }
  if (!creation) {
    throw new FirstEventRefused();
  }
  remember(entries, key, creation);
  return creation;
}

/** Refuse a row that is not the creation event this request expects. */
function requireCreation(row: StoredEvent, request: FirstEventRead,
  saved: FirstPosition | undefined, through: number | undefined) {
  if (row.event.silo !== request.silo || row.event.subject !== request.subject ||
      row.event.type !== request.type) {
    throw new FirstEventRefused();
  }
  if (through !== undefined && row.sequence !== through) {
    throw new FirstEventRefused();
  }
  if (saved && row.event.id !== saved.eventId) {
    throw new FirstEventRefused();
  }
}
