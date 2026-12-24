/** @file Retry interrupted JetStream requests until they succeed, fail or are cancelled. */
import timers from 'node:timers/promises';

import {
  RecoveryPhase, type JetStreamRecoveryOptions, type JetStreamRecoveryStatus,
} from './jetstream-recovery.types.ts';

/** Bound a single operation to four retries after the initial failure. */
const retryDelaysMs = [100, 200, 400, 800];

/** Retry JetStream work that can resume from its last saved position. */
export async function recoverJetStreamOperation<Value>(
  read: () => Promise<Value>, options: JetStreamRecoveryOptions,
): Promise<Value>
{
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
        const status: JetStreamRecoveryStatus = {
          operation, phase: RecoveryPhase.Exhausted, attempts,
        };
        report?.(status);
        const errorOptions = { cause: error };
        throw new Error(`${operation} recovery exhausted`, errorOptions);
      }
      attempts++;
      const fields = { err: error, operation, attempts, retryInMs };
      const status: JetStreamRecoveryStatus = {
        operation, phase: RecoveryPhase.Retrying, attempts,
      };
      report?.(status);
      const label = operation.toLowerCase();
      logger.warn(fields, `Retrying ${label} after JetStream failure`);
      const delayOptions = { signal };
      await timers.setTimeout(retryInMs, undefined, delayOptions);
      continue;
    }
    if (attempts > 0 && !signal.aborted) {
      const status: JetStreamRecoveryStatus = {
        operation, phase: RecoveryPhase.Recovered, attempts,
      };
      report?.(status);
      const fields = { operation, attempts };
      logger.info(fields, `${operation} recovered`);
    }
    return value;
  }
}
