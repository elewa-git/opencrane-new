/** @file Define the event and projection access needed for one silo’s budget pages. */

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';

/** Read one budget page. Server checks current access after the read settles. */
export type BudgetPageOptions = {
  /** Select the installation whose spending or limits the administrator requested. */
  silo: string;
  /** Check which events the projection needs to include. */
  store: EventStore;
  /** Load the budget rows and check their progress in PostgreSQL. */
  modelDb: Query;
};
