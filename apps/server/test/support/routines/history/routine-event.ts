/** @file Supply routine events for delivery, interruption and recovery tests. */

import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { event } from '@opencrane/event-store/testing';

import { MessageField } from '../../../conversations/examples.ts';

/** Keep the stop reason independent of the decoder under test. */
const exhausted = 'allowance_exhausted';

/** Assign the supplied data to a test event with the original command identifier. */
export function routineEvent(id: string, subject: string, type: string,
  data: EventPayload): EventEnvelope
{
  const template = event(id, subject, type);
  return { ...template, source: 'opencrane-server', commandId: id, data };
}

/** Simulate the budget writer declining one cent after the allowance ran out. */
export function stoppedRoutineBudget(rootId: string)
{
  const data = { rootId, reason: exhausted, attemptedBoundCents: 1, availableCents: 0 };
  const stopped = routineEvent('late-stop', 'budget-test', 'budget.root_stopped', data);
  stopped.source = 'models';
  stopped.principal = { kind: MessageField.System, id: 'models' };
  return stopped;
}
