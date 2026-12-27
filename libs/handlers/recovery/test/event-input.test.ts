/** @file Check which read failures are safe to repeat. */
import { expect, it } from 'vitest';

import { TimeoutError } from '@opencrane/nats-broker-fixture';
import { isEventInputUnavailable } from '@opencrane/handlers-recovery/event-input';
import { EventReadTimeoutError } from '@opencrane/projections/runner';

function recognisesInterruptedReads()
{
  const timeout = new EventReadTimeoutError(new Error('No next event'));
  expect(isEventInputUnavailable(timeout)).toBe(true);
  expect(isEventInputUnavailable(new TimeoutError())).toBe(true);
}

function rejectsUnrelatedErrors()
{
  const failure = new Error('EVENTS stream is incomplete');
  expect(isEventInputUnavailable(failure)).toBe(false);
  const nameOnly = { name: 'EventReadTimeoutError' };
  expect(isEventInputUnavailable(nameOnly)).toBe(false);
}

it('recognises a finite read timeout or a store outage', recognisesInterruptedReads);
it('leaves event gaps and unrelated failures to the caller', rejectsUnrelatedErrors);
