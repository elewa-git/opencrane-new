import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { event } from '@opencrane/event-store/testing';

export function routineEvent(id: string, subject: string, type: string,
  data: EventPayload): EventEnvelope {
  const template = event(id, subject, type);
  return { ...template, source: 'opencrane-server', commandId: id, data };
}

export function stoppedRoutineBudget(rootId: string) {
  const data = { rootId, reason: 'allowance_exhausted', attemptedBoundCents: 1, availableCents: 0 };
  const stopped = routineEvent('late-stop', 'budget-test', 'budget.root_stopped', data);
  stopped.source = 'models';
  stopped.principal = { kind: 'system', id: 'models' };
  return stopped;
}
