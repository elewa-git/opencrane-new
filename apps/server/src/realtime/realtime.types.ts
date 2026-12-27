/** @file Describe the sources and permissions needed for a live browser subscription. */
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { connectMemberFeed } from '@opencrane/projections-database/postgres';
import type { ChatOptions } from '../chat/options.ts';

/** Supply the member projection, its access checks and optional conversation settings. */
export interface RealtimeOptions
{
  /** Enable conversation subscriptions when chat is configured. */
  chat?: ChatOptions;
  /** Read the current access events or refuse delivery when the store is absent. */
  store?: EventStore | undefined;
  /** Find the signed-in member and read ordered directory updates. */
  feed: Awaited<ReturnType<typeof connectMemberFeed>>;
  /** Restrict reads and permission checks to this organisation. */
  binding: Binding;
}

/** Control session expiry checks and how often to check that the browser still responds. */
export interface SocketTiming
{
  /** Read the current time at upgrade and again before attaching a live feed. */
  sessionNow?: () => Date;
  /** Set the interval in milliseconds between checks for an unanswered ping. */
  heartbeatIntervalMs?: number;
}
