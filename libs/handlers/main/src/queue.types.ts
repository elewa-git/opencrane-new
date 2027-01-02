/** @file Describe worker callbacks, settings and PostgreSQL values used by the job queue. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { RegisteredSubscription } from '@opencrane/handlers-subscriptions/types';
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Db, Query } from '@opencrane/projections/db';

/** Share one cancellation signal and time limit with all the work for an attempt. */
export interface HandlerAttempt
{
  /** Stop pending work when the worker cancels this attempt. */
  signal: AbortSignal;
  /** Stop waiting at this point on the monotonic clock in milliseconds. */
  deadline: number;
}

/** Run a registered reaction with the database transaction for its queued event. */
export interface Handler extends RegisteredSubscription
{
  /**
   * Write SQL through the supplied transaction. Make external calls safe to retry
   * because the local receipt cannot commit a remote effect.
   */
  handle(event: EventEnvelope, transaction: Query, attempt?: HandlerAttempt): Promise<void>;
  /** Handle exhaustion only when the reaction saves durable failure evidence. */
  exhausted?(event: EventEnvelope): Promise<boolean>;
}

/** Configure the queue and its reactions for one installation. */
export interface RuntimeOptions
{
  /** Run queue operations and receipts in the database for this installation. */
  db: Db;
  /** Report failures without adding the event payload to the log. */
  logger: Logger;
  /** Reject saved jobs belonging to another installation. */
  silo: string;
  /** Register the reactions enabled by the worker settings. */
  handlers: readonly Handler[];
  /** Limit how many times a failed job may run again. */
  retryLimit?: number;
  /** Wait this many seconds before the first retry. */
  retryDelay?: number;
  /** Set how long a worker may hold a job before its claim expires. */
  expireInSeconds?: number;
}

/** Use PostgreSQL's scalar, array and JSON values when forwarding queue statements. */
export type QueueValue = string | number | boolean | Date | null | QueueValue[] | QueueRow;

/** Return the named fields selected by a queue statement. */
export type QueueRow = {
  /** Read a returned value by its SQL column name or alias. */
  [column: string]: QueueValue;
};

/** Carry the first database failure through one attempt to load queue settings. */
export interface QueueStartup
{
  /** Throw the original rejection before pollers can start, even when no reason was supplied. */
  rethrow?: () => never;
}
