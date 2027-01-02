/** @file Describe one saved grant as an access check reads it. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/**
 * Keep only the event fields that a grant check needs, so compact records can stand in for full
 * ones.
 */
export interface DecisionGrantRow {
  /** Give the position of the event in the log, which decides the order of changes. */
  sequence: number;
  /** Give the grant or revocation itself. */
  event: Pick<EventEnvelope, 'id' | 'type' | 'silo' | 'subject' | 'data'>;
}
