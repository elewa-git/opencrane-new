import type { Binding } from '@opencrane/authz';
import type { EventStore } from '@opencrane/event-store';
import type { Query, connectMemberFeed } from '@opencrane/projections';

export interface GroupOptions {
  silo: string;
  store: EventStore;
  db: Query;
  binding: Binding;
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
}
