/** @file Decide whether a saved change ended the turn for which permission was requested. */
import { z } from 'zod';

import type { EventEnvelope } from '@opencrane/events/envelope';

/** Accept a completion, failure or stop request only for the turn under review.
 * Reject an end record that omits its turn identifier.
 */
export function closesDecisionTurn(event: EventEnvelope, turnId: string) {
  const closingTypes = [
    'agent.turn_completed', 'agent.turn_failed', 'agent.turn_stop_requested',
  ];
  if (!closingTypes.includes(event.type)) {
    return false;
  }
  const fields = turnIdSchema.parse(event.data);
  return fields.turnId === turnId;
}

const turnIdFields = { turnId: z.string() };
/** Read the turn identifier without requiring fields specific to a single event type. */
export const turnIdSchema = z.object(turnIdFields);
