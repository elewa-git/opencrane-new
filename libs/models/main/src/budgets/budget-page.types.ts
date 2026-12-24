import type { EventStore } from '@opencrane/event-store';
import type { Query } from '@opencrane/projections';

/** Read one budget page. Server checks current access after the read settles. */
export type BudgetPageOptions = {
  /** Select the installation whose spending or limits the administrator requested. */
  silo: string;
  /** Check which events the projection needs to include. */
  store: EventStore;
  /** Load the budget rows and check their progress in PostgreSQL. */
  modelDb: Query;
};
