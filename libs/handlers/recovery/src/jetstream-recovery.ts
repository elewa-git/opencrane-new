import timers from 'node:timers/promises';
import type { Logger } from '@opencrane/observability';

const retryDelaysMs = [100, 200, 400, 800];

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
  isUnavailable: (error: unknown) => boolean;
  report?: JetStreamRecoveryReporter | undefined;
};

/** Retry JetStream work that can resume from its last saved position. */
export async function recoverJetStreamOperation<Value>(
  read: () => Promise<Value>, options: JetStreamRecoveryOptions,
): Promise<Value> {
  const { operation, signal, logger, isUnavailable, report } = options;
  let attempts = 0;
  while (true) {
    signal.throwIfAborted();
    let value: Value;
    try {
      value = await read();
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof Error) || !isUnavailable(error)) {
        throw error;
      }
      const retryInMs = retryDelaysMs[attempts];
      if (retryInMs === undefined) {
        const status: JetStreamRecoveryStatus = { operation, phase: 'exhausted', attempts };
        report?.(status);
        const errorOptions = { cause: error };
        throw new Error(`${operation} recovery exhausted`, errorOptions);
      }
      attempts++;
      const fields = { err: error, operation, attempts, retryInMs };
      const status: JetStreamRecoveryStatus = { operation, phase: 'retrying', attempts };
      report?.(status);
      const label = operation.toLowerCase();
      logger.warn(fields, `Retrying ${label} after JetStream failure`);
      const delayOptions = { signal };
      await timers.setTimeout(retryInMs, undefined, delayOptions);
      continue;
    }
    if (attempts > 0 && !signal.aborted) {
      const status: JetStreamRecoveryStatus = { operation, phase: 'recovered', attempts };
      report?.(status);
      const fields = { operation, attempts };
      logger.info(fields, `${operation} recovered`);
    }
    return value;
  }
}
