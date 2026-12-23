import { randomUUID } from 'node:crypto';
import { parseEventByType, type EventEnvelope } from '@opencrane/events';

/**
 * Validate the models service’s event before it reaches the log, using the event identifier to
 * recognise a repeated command.
 */
export function envelope(silo: string, subject: string, type: string, payload: unknown,
  id: string = randomUUID(), now = new Date()): EventEnvelope {
  const parsed = parseEventByType({ id, commandId: id, type, subject, silo, data: payload,
    source: 'models', time: now.toISOString(), principal: { kind: 'system', id: 'models' } });
  if (!parsed.success) throw new Error('Invalid model event');
  return parsed.event;
}
