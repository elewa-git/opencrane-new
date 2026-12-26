/** @file Describe a recoverable event request and report its progress to the worker. */
import type { Logger } from '@opencrane/observability/service-logger.types';

/** Identify the request that can restart at the last confirmed event position. */
export const RecoveryOperation = {
  /** Fetch the next message from the dispatcher's subscription. */
  DispatcherPull: 'Dispatcher pull',
  /** Confirm that the dispatcher saved the requested work. */
  DispatcherAcknowledgement: 'Dispatcher acknowledgement',
  /** Read the next batch of changes to assistant computers. */
  ComputerWatcher: 'Computer watcher read',
  /** Check how far a live projection must read. */
  ProjectionHead: 'Projection head read',
  /** Read events for the live projection. */
  ProjectionEvent: 'Projection event read',
} as const;

/** Tell a worker whether to keep waiting for an interrupted request. */
export const RecoveryPhase = {
  /** Wait before trying the interrupted request again. */
  Retrying: 'retrying',
  /** Continue after a successful retry. */
  Recovered: 'recovered',
  /** Stop because all attempts failed. */
  Exhausted: 'exhausted',
} as const;

/** Describe the latest result without exposing the failed request. */
export type JetStreamRecoveryStatus = {
  /** Identify the affected worker and the step it is performing. */
  operation: typeof RecoveryOperation[keyof typeof RecoveryOperation];
  /** Report progress or the final outcome. */
  phase: typeof RecoveryPhase[keyof typeof RecoveryPhase];
  /** Count retries after the first request. */
  attempts: number;
};

/** Let a worker report progress without changing the outcome of a request. */
export type JetStreamRecoveryReporter = (status: JetStreamRecoveryStatus) => void;

/** Supply the worker's shutdown signal and its decision about which errors are temporary. */
export type JetStreamRecoveryOptions = {
  /** Identify the request in logs and recovery updates. */
  operation: JetStreamRecoveryStatus['operation'];
  /** Cancel the pending wait when shutdown starts. */
  signal: AbortSignal;
  /** Keep the cause of a failed attempt in the worker log. */
  logger: Logger;
  /** Return true only if repeating this operation is safe. */
  isUnavailable: (error: Error) => boolean;
  /** Optionally publish the latest progress to the worker supervisor. */
  report?: JetStreamRecoveryReporter | undefined;
};
