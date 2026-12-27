import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';
import type { connectMemberFeed } from '@opencrane/projections-database/postgres';

/** Check participation against saved changes and the permissions for the same silo. */
export interface ParticipationOptions {
  silo: string;
  store: EventStore;
  db: Query;
  binding: Binding;
}

/** Group commands also look up the current member through the feed. */
export interface GroupOptions extends ParticipationOptions {
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
}
