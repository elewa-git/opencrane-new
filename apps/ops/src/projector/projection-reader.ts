/** @file Recover interrupted event reads for live projections and propagate table update failures. */
import { recoverJetStreamOperation } from '@opencrane/handlers-recovery';
import { isEventInputUnavailable } from '@opencrane/handlers-recovery/event-input';
import {
  RecoveryOperation, RecoveryPhase, type JetStreamRecoveryStatus,
} from '@opencrane/handlers-recovery/types';
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Db } from '@opencrane/projections/db';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type {
  EventSource, RecoverProjectionRead,
} from '@opencrane/projections/models/event-source';
import type { Projection } from '@opencrane/projections/models/projection';


/** Distinguish a check for new events from a request for their data. */
const positionRead: Parameters<RecoverProjectionRead>[0] = 'head';

/** Keep a live drain running through brief source failures while applying each batch once. */
export function createLiveProjectionRunner(
  db: Db, source: EventSource, logger: Logger, signal: AbortSignal,
): (projection: Projection) => Promise<void>
{
  const runner = new ProjectionRunner(db, source, logger);

  /** Log when the shared retry policy gives up and the worker must stop. */
  function reportExhaustion({ operation, phase, attempts }: JetStreamRecoveryStatus)
  {
    if (phase === RecoveryPhase.Exhausted) {
      const fields = { operation, attempts };
      logger.error(fields, `${operation} recovery exhausted`);
    }
  }

  /** Apply the shared recovery budget to a single acquisition and honour caller cancellation. */
  const recoverRead: RecoverProjectionRead = async function recoverRead(operation, read)
  {
    const label = operation === positionRead
      ? RecoveryOperation.ProjectionHead : RecoveryOperation.ProjectionEvent;
    const recovery = { operation: label, signal, logger, isUnavailable: isEventInputUnavailable,
      report: reportExhaustion } as const;
    try {
      await recoverJetStreamOperation(read, recovery);
    } finally {
      signal.throwIfAborted();
    }
  };

  const options = { signal, recoverRead };

  /** Drain while leaving inspection, preparation and writes outside recovery. */
  function run(projection: Projection)
  {
    return runner.run(projection, options);
  }
  return run;
}
