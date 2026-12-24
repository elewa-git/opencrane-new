/** @file Record timings for desktop access and delivery without logging the screen or tickets. */
import type { FastifyBaseLogger } from 'fastify';
import type { ViewStopReason } from '@opencrane/events-computers-viewing/views.types';
import type { ViewCheckBoundary } from '@opencrane/computers-viewing/access';

import { ViewOutcome, ViewPhase, ViewStage } from '@opencrane/computers-viewing/timing';

/** Separate access failures from ordinary delivery timings in structured logs. */
export const ViewOperation = {
  /** Identify a browser session that could not be read. */
  Session: 'view.session',
  /** Record a refusal before a desktop opens. */
  Refusal: 'view.refused',
  /** Identify a failed attempt to save the end of viewing. */
  Stop: 'view.stop',
  /** Record elapsed time without any ticket or screen content. */
  Timing: 'view.timing',
} as const;

const timingMessage = 'Live view timing';
const slowRenewalMs = 250;

type Stage = typeof ViewStage[keyof typeof ViewStage];
type Outcome = typeof ViewOutcome[keyof typeof ViewOutcome] | ViewStopReason;
interface Details {
  boundary?: ViewCheckBoundary;
  phase?: typeof ViewPhase[keyof typeof ViewPhase];
  checkedAtMonotonic?: number;
  validUntil?: number;
}

// Only fixed labels, generated identifiers and timings cross this logging boundary.
// Never pass headers, tickets, error messages, desktop bytes or upstream stderr here.
/** Keep desktop timings in the request logger without recording credentials or pictures. */
export function viewTiming(
  logger: FastifyBaseLogger,
  sessionId: string,
)
{
  const began = performance.now();
  /** Keep quick renewals at debug level and make delays and failures visible. */
  function record(stage: Stage, outcome: Outcome, durationMs = 0, details: Details = {})
  {
    const fields = {
      operation: ViewOperation.Timing, sessionId, stage, outcome,
      durationMs: Math.round(durationMs), elapsedMs: Math.round(performance.now() - began),
      ...details,
    };
    if (stage === ViewStage.Check && outcome === ViewOutcome.Succeeded &&
      durationMs < slowRenewalMs && details.phase === ViewPhase.Renewal) {
      logger.debug(fields, timingMessage);
      return;
    }
    logger.info(fields, timingMessage);
  }
  return record;
}
