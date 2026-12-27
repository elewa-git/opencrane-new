/** @file Describe what the Ops launcher supplies to start a live projector. */
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Db } from '@opencrane/projections/db';
import type { EventSource } from '@opencrane/projections/models/event-source';

import type { workerMode, WorkerMode } from '../worker/modes.ts';

/** A dispatcher reacts to events and never runs as a table projector. */
export type ProjectionMode = Exclude<ReturnType<typeof workerMode>, typeof WorkerMode.Dispatcher>;

/** Keep ownership of connections and process shutdown in the launcher. */
export interface ProjectionStartup
{
  /** Select the extra tables that must stay in step with the main projection. */
  readonly mode: ProjectionMode;
  /** Initialise and update tables on the database opened for this worker. */
  readonly database: Db;
  /** Record progress under the same service name as the launcher. */
  readonly logger: Logger;
  /** Stop the current read or the delay before the next poll. */
  readonly signal: AbortSignal;
  /** Set up the private Memory schema only when the database uses it. */
  readonly prepareMemorySchema: boolean;
  /** Run the budget owner's existing setup after its main tables are ready. */
  readonly prepareBudgets: (database: Db, source: EventSource, logger: Logger) => Promise<void>;
}
