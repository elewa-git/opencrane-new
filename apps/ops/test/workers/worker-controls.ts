/** @file Coordinate each worker test with its child process without changing the Ops service. */

/** Select the operation the worker fixture pauses or fails through WORKER_TEST_FAULT. */
export const WorkerFault = {
  /** Run the worker normally without a staged failure. */
  None: '',
  /** Hold the computer watcher until the parent asks it to fail. */
  Watcher: 'watcher',
  /** Fail a connection scan after the parent releases it. */
  Scan: 'scan',
  /** Report which NATS inbox is waiting for the next event. */
  Pull: 'pull',
  /** Pause the next gateway generation before the event is appended. */
  Preparation: 'preparation',
} as const;

/** Mark progress across process messages and the in-process shutdown log. */
export const WorkerSignal = {
  /** The watcher can now be released to fail. */
  WatcherReady: 'watcher-ready',
  /** The connection scan is waiting for the parent. */
  ScanReady: 'scan-ready',
  /** The worker reached gateway preparation while holding the content lock. */
  Preparing: 'preparing',
  /** Background handlers have stopped using the worker’s connections. */
  RuntimeStopped: 'runtime-stopped',
  /** The watcher has seen its stop signal. */
  WatcherStopped: 'watcher-stopped',
  /** The event store is about to close. */
  StorageClosing: 'storage-closing',
  /** The worker has begun closing its read-only content connection. */
  ContentClose: 'content-close',
  /** The worker has begun closing its job database connection. */
  JobsClose: 'jobs-close',
} as const;
