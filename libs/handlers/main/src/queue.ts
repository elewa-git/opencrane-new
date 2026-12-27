/** @file Run saved handler jobs in order and keep receipts with their database changes. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import {
  PgBoss, policies, scheduleMissedPolicies, states, type JobWithMetadata, type Queue,
} from 'pg-boss';

import { HandlerQueue } from '@opencrane/events/handlers';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { runHandler } from '@opencrane/observability-handlers';
import type { Query } from '@opencrane/projections/db';

import { withinAttempt } from './attempt.ts';
import { handlerJobKey } from './job-key.ts';
import type { QueueRow, QueueStartup, QueueValue, RuntimeOptions } from './queue.types.ts';
import { checkHandlers } from '@opencrane/handlers-subscriptions/registration';
import type { Handler, HandlerAttempt } from './registration.ts';

/** Reserve one slot per handler to leave database connections for Server and other workers. */
export const handlerWorkerConcurrency = 1;

const defaultRetryLimit = 5;
const initialRetrySeconds = 1;
const pollIntervalSeconds = 0.5;
const shutdownTimeoutMs = 10_000;
const defaultLifetimeSeconds = 60;
const hostedImageLifetimeSeconds = 1_200;
// A zero retention limit tells pg-boss to leave failed jobs available for recovery.
const keepFailedJobs = 0;
const nightlyQueue = 'dream-nightly';
const nightlySchedule = '0 2 * * *';

// Only these messages may reach stored job errors for private cleanup and welcome work.
const memoryCleanupFailure = 'Memory cleanup attempt failed';
const connectionCleanupFailure = 'Connection cleanup attempt failed';
const welcomeFailure = 'Welcome completion attempt failed';

/** Give the hosted image inspector time to finish the scan before its claim expires. */
function jobLifetimeSeconds(name: Handler['name']): number
{
  if (name === HandlerQueue.CheckHostedImage)
    return hostedImageLifetimeSeconds;

  return defaultLifetimeSeconds;
}

/** Use the same diagnostic queue when registering and processing failed deliveries. */
function failedQueue(name: Handler['name']): string
{
  return `${name}-dead`;
}

/** Keep retained failures visible until a replay succeeds. */
function hasFailed(job: JobWithMetadata<EventEnvelope>): boolean
{
  return job.state === states.failed;
}

/** Run pg-boss statements on the same connection as the saved event. */
function transactionAdapter(tx: Query)
{
  /** Send the statement and its values through the existing transaction. */
  function executeSql(sql: string, values?: QueueValue[])
  {
    return tx.query<QueueRow>(sql, values);
  }

  return { executeSql };
}

/**
 * Retain jobs until they succeed so later events cannot pass a failure.
 * Use the insertion time to keep events ordered within one transaction.
 */
async function retainJob(
  tx: Query,
  name: string,
  id: string,
): Promise<void>
{
  await tx.query(
    "UPDATE pgboss.job SET keep_until = 'infinity', created_on = clock_timestamp() " +
      "WHERE name = $1 AND id = $2",
    [name, id],
  );
}

/** Use a dedicated pg-boss schema in the supplied silo database. */
export class HandlerRuntime
{
  private scheduler: PgBoss | undefined;
  private startup: QueueStartup | undefined;
  private readonly enqueueDatabase = new AsyncLocalStorage<Query>();
  /** Use this queue for the registered reactions and their recovery jobs. */
  readonly boss: PgBoss;
  /** Read the configured handlers, installation and retry limits for this runtime. */
  readonly options: RuntimeOptions;
  /** Reject conflicting registrations before creating the queue client. */
  constructor(options: RuntimeOptions)
  {
    checkHandlers(options.handlers);
    this.options = options;
    const executeSql = this.executeSql.bind(this);
    const database = { executeSql };
    const bossOptions = { db: database, schedule: false };
    this.boss = new PgBoss(bossOptions);
    /** Report a queue failure to the worker logger. */
    function queueFailed(err: Error)
    {
      const fields = { err };
      options.logger.error(fields, "handler.queue_failed");
    }
    this.boss.on("error", queueFailed);
  }

  /** Share the enqueue transaction and preserve the first failure while loading settings. */
  private async executeSql(sql: string, values?: QueueValue[])
  {
    // Keep queue-setting reads on the enqueue transaction too, so a full
    // reaction pool cannot make dispatch borrow another connection.
    const database = this.enqueueDatabase.getStore() ?? this.options.db;
    try {
      return await database.query<QueueRow>(sql, values);
    } catch (error) {
      /** Pass the original rejection back to startup, even if the driver supplied no reason. */
      function rethrow(): never
      {
        throw error;
      }
      if (this.startup && !this.startup.rethrow)
        this.startup.rethrow = rethrow;
      throw error;
    }
  }

  /** Create each handler queue and reload its retry settings before workers begin polling. */
  async start(): Promise<void>
  {
    await this.startBoss();
    await this.options.db.query(`CREATE TABLE IF NOT EXISTS handler_receipts (
      handler TEXT NOT NULL, event_id TEXT NOT NULL, PRIMARY KEY (handler, event_id))`);
    for (const handler of this.options.handlers) {
      const deadLetter = failedQueue(handler.name);
      const failureSettings = { policy: policies.standard, deleteAfterSeconds: keepFailedJobs };
      await this.ensureQueue(deadLetter, failureSettings);
      const queueSettings = {
        policy: policies.key_strict_fifo,
        deadLetter,
        deleteAfterSeconds: keepFailedJobs,
        retryLimit: this.options.retryLimit ?? defaultRetryLimit,
        retryDelay: this.options.retryDelay ?? initialRetrySeconds,
        retryBackoff: true,
        expireInSeconds: this.options.expireInSeconds ?? jobLifetimeSeconds(handler.name),
      };
      await this.ensureQueue(handler.name, queueSettings);
    }
    // Reload settings once after queue creation empties pg-boss's cache. Otherwise
    // every poller can request the same settings at once before any work starts.
    const stopOptions = { close: false };
    await this.boss.stop(stopOptions);
    await this.startBoss();
  }

  /** Stop startup if pg-boss caught a failed settings read instead of reporting it. */
  private async startBoss(): Promise<void>
  {
    const startup: QueueStartup = {};
    this.startup = startup;
    try {
      await this.boss.start();
      startup.rethrow?.();
    } finally {
      this.startup = undefined;
    }
  }

  /** Refuse to run when an existing queue has different ordering or retry settings. */
  private async ensureQueue(
    name: string,
    options: Omit<Queue, "name">,
  ): Promise<void>
  {
    await this.boss.createQueue(name, options);
    const queue = await this.boss.getQueue(name);
    for (const [key, value] of Object.entries(options)) {
      if (!queue || Reflect.get(queue, key) !== value) {
        throw new Error(`Incompatible handler queue: ${name}/${key}`);
      }
    }
  }

  /** Queue a live event inside the transaction that advances its dispatcher. */
  async enqueue(handler: Handler, event: EventEnvelope, tx: Query): Promise<void>
  {
    const singletonKey = handlerJobKey(handler.name, event);
    const boss = this.boss;
    /** Send through the active transaction with the ordering key for this event. */
    function send()
    {
      const sendOptions = { singletonKey, db: transactionAdapter(tx) };
      return boss.send(handler.name, event, sendOptions);
    }
    const id = await this.enqueueDatabase.run(tx, send);
    if (!id) {
      throw new Error("Handler enqueue refused");
    }
    await retainJob(tx, handler.name, id);
  }

  /** Hold historical jobs until the scan finishes and workers can use the new subscriptions. */
  async enqueueBatch(handler: Handler, events: EventEnvelope[], tx: Query,
    queuedBefore: number): Promise<number>
  {
    if (!events.length) {
      return 0;
    }
    /** Keep the same ordering key for historical and live deliveries. */
    function job(event: EventEnvelope)
    {
      const singletonKey = handlerJobKey(handler.name, event);
      return { data: event, singletonKey };
    }
    const jobs = events.map(job);
    const options = { db: transactionAdapter(tx), returnId: true };
    const boss = this.boss;
    /** Request the saved job IDs so the batch can be held until the upgrade completes. */
    function insert()
    {
      return boss.insert(handler.name, jobs, options);
    }
    const ids = await this.enqueueDatabase.run(tx, insert);
    if (!ids || ids.length !== jobs.length) {
      throw new Error('Handler batch enqueue refused');
    }
    // Give every saved batch a lasting order before any later live job can arrive.
    // Leave enough time slots for every possible match through the target checkpoint.
    await tx.query(
      "UPDATE pgboss.job AS job SET keep_until = 'infinity', start_after = 'infinity', " +
      "created_on = (SELECT created_on - target * $3::int * interval '1 microsecond' " +
      "FROM handler_upgrade WHERE id = 1) + ($4::bigint + batch.ordinal) * interval '1 microsecond' " +
      "FROM unnest($2::uuid[]) WITH ORDINALITY AS batch(id, ordinal) " +
      "WHERE job.name = $1 AND job.id = batch.id",
      [handler.name, ids, this.options.handlers.length, queuedBefore],
    );
    return ids.length;
  }

  /** Start a poller for each registered reaction and its optional failure handler. */
  async work(concurrency = handlerWorkerConcurrency): Promise<void>
  {
    for (const handler of this.options.handlers) {
      const workOptions = {
        includeMetadata: true,
        batchSize: 1,
        localConcurrency: concurrency,
        pollingIntervalSeconds: pollIntervalSeconds,
      } as const;
      /** Run the claimed job in the transaction that records its receipt. */
      const processJobs = async (jobs: JobWithMetadata<EventEnvelope>[]) =>
      {
        const job = jobs[0];
        if (job)
          await this.apply(handler, job);
      };
      /** Check the original job before recording that retries have run out. */
      const processDeadJobs = async (jobs: JobWithMetadata<EventEnvelope>[]) =>
      {
        const job = jobs[0];
        if (job)
          await this.recordExhaustion(handler, job);
      };
      await this.boss.work<EventEnvelope, void, typeof workOptions>(
        handler.name, workOptions, processJobs,
      );
      if (handler.exhausted) {
        await this.boss.work<EventEnvelope, void, typeof workOptions>(
          failedQueue(handler.name), workOptions, processDeadJobs,
        );
      }
    }
  }

  /** Reject a failed delivery from another installation, handler or event stream. */
  private async recordExhaustion(
    handler: Handler,
    job: JobWithMetadata<EventEnvelope>,
  ): Promise<void>
  {
    const parsed = parseEventByType(job.data);
    const originalId = job.sourceId;
    if (!parsed.success || !originalId || !handler.eventTypes.includes(parsed.event.type) ||
        parsed.event.silo !== this.options.silo ||
        handlerJobKey(handler.name, parsed.event) !== job.singletonKey) {
      throw new Error('Invalid cleanup dead-letter job');
    }
    await this.reportFailedOriginal(handler, parsed.event, originalId, job.data);
  }

  /** Report a retained failed job, including when its diagnostic copy also failed. */
  async reportFailedOriginal(
    handler: Handler,
    event: EventEnvelope,
    originalId: string,
    expectedData: EventEnvelope = event,
  ): Promise<boolean>
  {
    if (handler.name !== HandlerQueue.CleanupMemory ||
        (event.type !== MemoryChangeEventType.Forgotten &&
          event.type !== MemoryChangeEventType.Corrected) ||
        event.silo !== this.options.silo) {
      throw new Error('Invalid cleanup original');
    }
    const original = await this.options.db.query<{ state: string; data: EventEnvelope }>(
      'SELECT state, data FROM pgboss.job WHERE name=$1 AND id=$2',
      [handler.name, originalId],
    );
    const saved = original.rows[0];
    if (saved?.state !== states.failed || !isDeepStrictEqual(saved.data, expectedData)) {
      return false;
    }
    if (!handler.exhausted)
      throw new Error('Cleanup exhaustion handler missing');
    const appended = await handler.exhausted(event);
    if (appended) {
      const fields = { changeId: event.id,
        scopeId: event.subject.slice('scope-'.length), jobId: originalId };
      this.options.logger.error(fields, 'Memory cleanup retries exhausted');
    }
    return appended;
  }

  /** Check the job and lock its current claim before recording a handler receipt. */
  private async apply(
    handler: Handler,
    job: JobWithMetadata<EventEnvelope>,
  ): Promise<void>
  {
    const parsed = parseEventByType(job.data);
    if (
      !parsed.success ||
      parsed.event.silo !== this.options.silo ||
      !handler.eventTypes.includes(parsed.event.type) ||
      handlerJobKey(handler.name, parsed.event) !== job.singletonKey
    ) {
      throw new Error("Invalid handler job");
    }
    const event = parsed.event;
    const database = this.options.db;
    /** Hold the claim until the receipt and its effects commit together. */
    async function attempt(tx: Query, context: HandlerAttempt)
    {
      // Hold this attempt until commit, so expiry or replay cannot start
      // another SQL writer while the transaction is running.
      const claim = await tx.query<{ state: string; retry_count: number }>(
        'SELECT state, retry_count FROM pgboss.job WHERE name = $1 AND id = $2 FOR UPDATE',
        [handler.name, job.id],
      );
      if (claim.rows[0]?.state !== states.active || claim.rows[0].retry_count !== job.retryCount) {
        throw new Error('Handler attempt lost its claim');
      }
      const receipt = await tx.query<{ event_id: string }>(
        'INSERT INTO handler_receipts VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING event_id',
        [handler.name, event.id],
      );
      if (receipt.rows.length) {
        await handler.handle(event, tx, context);
      }
      job.signal.throwIfAborted();
    }
    /** Limit the work to the remaining claim time and stop if the job is cancelled. */
    async function transactionWork(transaction: Query)
    {
      await withinAttempt(transaction, job.signal, job.expireInSeconds, attempt);
    }
    /** Commit the receipt only if the handler completes. */
    async function perform()
    {
      await database.transaction(transactionWork);
    }
    if (handler.name === HandlerQueue.CleanupMemory ||
        handler.name === HandlerQueue.CleanupConnection) {
      // Keep custody errors out of logs and the job queue's saved error output.
      try {
        await perform();
      } catch {
        const failure = handler.name === HandlerQueue.CleanupMemory
          ? memoryCleanupFailure : connectionCleanupFailure;
        throw new Error(failure);
      }
      return;
    }
    if (handler.name === HandlerQueue.CompleteWelcome) {
      // Keep the personal stream id and any private failure out of logs and failed jobs.
      try {
        await perform();
      } catch {
        throw new Error(welcomeFailure);
      }
      return;
    }
    const run = { handler: handler.name, eventId: event.id, eventType: event.type,
      stream: event.subject, attempt: job.retryCount + 1 };
    await runHandler(this.options.logger, run, perform);
  }

  /** List failed jobs even after their diagnostic copies expire. */
  async deadLetters(name: Handler["name"])
  {
    const jobs = await this.boss.findJobs<EventEnvelope>(name);
    return jobs.filter(hasFailed);
  }

  /** Retry the original failed job to preserve the order of later deliveries. */
  async replay(name: Handler["name"], id: string, options = { resetRetries: false }): Promise<void>
  {
    const boss = this.boss;
    const retryLimit = this.options.retryLimit ?? defaultRetryLimit;
    /** Lock the retained job before resetting its retry allowance. */
    async function retryOriginal(tx: Query)
    {
      const result = await tx.query<{ state: string }>(
        "SELECT state FROM pgboss.job WHERE name = $1 AND id = $2 FOR UPDATE",
        [name, id],
      );
      if (result.rows[0]?.state !== states.failed) {
        throw new Error("Dead-letter head not found");
      }
      const retryOptions = { db: transactionAdapter(tx) };
      await boss.retry(name, id, retryOptions);
      if (options.resetRetries) {
        // Give repaired jobs the normal retry allowance if a dependency is still catching up.
        await tx.query(
          'UPDATE pgboss.job SET retry_count=0, retry_limit=$3, started_on=NULL ' +
          'WHERE name=$1 AND id=$2',
          [name, id, retryLimit],
        );
      }
    }
    await this.options.db.transaction(retryOriginal);
  }

  /** Register the nightly Memory worker before starting its clock and catch-up scan. */
  async startNightly(scan: (occurrence: Date) => Promise<void>): Promise<void>
  {
    await scheduleNightly(this.boss, this.options.silo, scan);
    const database = transactionAdapter(this.options.db);
    const schedulerOptions = { db: database, supervise: false };
    const scheduler = new PgBoss(schedulerOptions);
    this.scheduler = scheduler;
    const logger = this.options.logger;
    /** Report scheduler errors to the same logger as the worker. */
    function failed(err: Error)
    {
      const fields = { err };
      logger.error(fields, 'Nightly scheduler failed');
    }
    scheduler.on('error', failed);
    // Start the native timekeeper only after the host has registered its workers and manifest.
    await scheduler.start();
    const payload = { silo: this.options.silo };
    await this.boss.send(nightlyQueue, payload);
  }

  /** Stop the nightly clock before waiting for active jobs to finish. */
  async stop(): Promise<void>
  {
    await this.scheduler?.stop();
    const stopOptions = { graceful: true, timeout: shutdownTimeoutMs };
    await this.boss.stop(stopOptions);
  }
}

/** Remove failed triggers only after each original night has been scanned. */
async function recoverNightly(boss: PgBoss, silo: string,
  scan: (occurrence: Date) => Promise<void>)
{
  const payload = { silo };
  const options = { data: payload };
  const jobs = await boss.findJobs<{ silo: string }>(nightlyQueue, options);
  for (const job of jobs) {
    if (job.state !== states.failed) {
      continue;
    }
    // Keep the failed trigger until every scope has a saved result for its original night.
    await scan(job.createdOn);
    await boss.deleteJob(nightlyQueue, job.id);
  }
}

/** Schedule a single nightly Memory scan in UTC and retain missed work for recovery. */
export async function scheduleNightly(boss: PgBoss, silo: string,
  scan: (occurrence: Date) => Promise<void>)
{
  // Retain exhausted triggers so startup or a later night can recover them.
  const queue = {
    retryLimit: defaultRetryLimit,
    retryDelay: initialRetrySeconds,
    retryBackoff: true,
    deleteAfterSeconds: keepFailedJobs,
  };
  await boss.createQueue(nightlyQueue, queue);
  await boss.updateQueue(nightlyQueue, queue);
  /** Complete earlier scans for this installation before scanning the current night. */
  async function deliver(jobs: JobWithMetadata<{ silo: string }>[])
  {
    for (const job of jobs) {
      if (job.data.silo !== silo) {
        throw new Error('Foreign nightly trigger');
      }
      await recoverNightly(boss, silo, scan);
      await scan(job.createdOn);
    }
  }
  const workOptions = { includeMetadata: true } as const;
  await boss.work(nightlyQueue, workOptions, deliver);
  const options = { tz: 'UTC', key: silo, missed: scheduleMissedPolicies.skip };
  const payload = { silo };
  await boss.schedule(nightlyQueue, nightlySchedule, payload, options);
}
