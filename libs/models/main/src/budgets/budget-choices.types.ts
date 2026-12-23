import type { EventStore } from '@opencrane/event-store';
import type { Query } from '@opencrane/projections';

/** Read choices for one silo. Server checks the administrator after the read settles. */
export type BudgetChoiceOptions = {
  silo: string;
  store: EventStore;
  modelDb: Query;
};
