/** @file Record timings for desktop access and delivery without logging the screen or tickets. */
import type { FastifyBaseLogger } from 'fastify';
import type { ViewStopReason } from '@opencrane/events-computers-viewing/views.types';
import type { ViewCheckBoundary } from '@opencrane/computers-viewing/access';

type Stage = 'ticket_issue' | 'websocket_upgrade' | 'start_audit' | 'upstream_open'
  | 'pod_lookup' | 'first_upstream_bytes' | 'first_browser_frame'
  | 'lease_check' | 'lease_pause' | 'lease_resume' | 'stop';
type Outcome = 'started' | 'ok' | 'denied' | 'error' | ViewStopReason;
interface Details {
  boundary?: ViewCheckBoundary;
  phase?: 'admission' | 'upgrade' | 'post_audit' | 'renewal';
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
      operation: 'view.timing', sessionId, stage, outcome,
      durationMs: Math.round(durationMs), elapsedMs: Math.round(performance.now() - began),
      ...details,
    };
    if (stage === 'lease_check' && outcome === 'ok' && durationMs < 250 &&
      details.phase === 'renewal') {
      logger.debug(fields, 'Live view timing');
      return;
    }
    logger.info(fields, 'Live view timing');
  }
  return record;
}
