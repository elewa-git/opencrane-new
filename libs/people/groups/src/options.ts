/** @file Name the services that group and participation checks need from their caller. */
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';
import type { connectMemberFeed } from '@opencrane/projections-database/postgres';

/** Check participation against saved changes and the permissions for the same silo. */
export interface ParticipationOptions {
  /** Identify the silo whose members and events are checked. */
  silo: string;
  /** Read saved events and append new ones. */
  store: EventStore;
  /** Look up the read tables. These may lag behind the event log. */
  db: Query;
  /** Locate the permission data for the same silo. */
  binding: Binding;
}

/** Group commands also look up the current member through the feed. */
export interface GroupOptions extends ParticipationOptions {
  /** Find the current member for a sign-in account. */
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
}
