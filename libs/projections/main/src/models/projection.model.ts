/** @file Describe what a read table must provide so that the runner can keep it up to date. */
import type { EventEnvelope } from "@opencrane/events-envelope/types";
import type { StoredEvent } from "@opencrane/event-store/contract";

import type { Query } from "../db.ts";

/** Describe one read table, or a set of tables that change together. */
export interface Projection {
  /** Identify the saved position. Changing the name starts the table again from the first event. */
  name: string;
  /** Create missing tables without changing existing rows. This runs on every start. */
  create(db: Query): Promise<void>;
  /** Remove the tables before a rebuild. */
  drop(db: Query): Promise<void>;
  /**
   * Save one event. Write only through the supplied database, so that the rows and the saved
   * position commit together.
   */
  apply(db: Query, event: EventEnvelope, position: number): Promise<void>;
  /** Apply adjacent reply deltas together without changing their saved order or positions. */
  applyReplies?(db: Query, events: StoredEvent[]): Promise<void>;
  /** Read outside dependencies before opening the transaction; return only database work. */
  prepare?(event: EventEnvelope): Promise<Projection['apply']>;
  /** Record completion only after all events from position one have been applied. */
  completeRebuild?(db: Query): Promise<void>;
  /** Read metadata through a fixed position before any payload preparation. */
  inspectHistory?(events: AsyncIterable<StoredEvent>): Promise<void>;
}
