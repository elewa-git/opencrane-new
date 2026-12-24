/** @file Describe a recoverable event request and report its progress to the worker. */
import type { Logger } from '@opencrane/observability';

export type JetStreamRecoveryStatus = {
  operation: 'Dispatcher pull' | 'Dispatcher acknowledgement' | 'Computer watcher read'
    | 'Projection head read' | 'Projection event read';
  phase: 'retrying' | 'recovered' | 'exhausted';
  attempts: number;
};

export type JetStreamRecoveryReporter = (status: JetStreamRecoveryStatus) => void;

export type JetStreamRecoveryOptions = {
  operation: JetStreamRecoveryStatus['operation'];
  signal: AbortSignal;
  logger: Logger;
  isUnavailable: (error: Error) => boolean;
  report?: JetStreamRecoveryReporter | undefined;
};
