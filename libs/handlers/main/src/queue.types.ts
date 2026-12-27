/** @file Describe the worker settings and PostgreSQL values used by the job queue. */
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Db } from '@opencrane/projections/db';

import type { Handler } from './registration.ts';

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
