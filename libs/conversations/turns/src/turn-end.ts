/** @file Decide whether a saved change ended the turn for which permission was requested. */
import { z } from 'zod';

import { ConversationEventType } from '@opencrane/events-conversations/names';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { ComputerReportType } from '@opencrane/events-conversations-reports';

const closingTypes: readonly string[] = [
  ComputerReportType.TurnCompleted,
  ComputerReportType.TurnFailed,
  ConversationEventType.TurnStopRequested,
];

const turnIdFields = { turnId: z.string() };

/** Read the turn identifier without requiring fields specific to a single event type. */
export const turnIdSchema = z.object(turnIdFields);

/**
 * Match a completion, failure or stop request to the turn under review.
 * Reject an end record that omits its turn identifier.
 */
export function closesDecisionTurn(event: EventEnvelope, turnId: string)
{
  if (!closingTypes.includes(event.type))
    return false;

  const fields = turnIdSchema.parse(event.data);
  return fields.turnId === turnId;
}
