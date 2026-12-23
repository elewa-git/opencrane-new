import type { Binding } from '@opencrane/authz';
import type { EventStore } from '@opencrane/event-store';
import type { Query } from '@opencrane/projections';

/** Check participation against saved changes and the permissions for the same silo. */
export interface ParticipationOptions {
  silo: string;
  store: EventStore;
  db: Query;
  binding: Binding;
}
