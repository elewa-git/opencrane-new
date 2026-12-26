/** @file Check which read failures are safe to repeat. */
import { expect, it } from 'vitest';

import { TimeoutError } from '@opencrane/event-store/testing';
import { isEventInputUnavailable } from '@opencrane/handlers-recovery/event-input';
import { EventReadTimeoutError } from '@opencrane/projections/runner';

function recognisesInterruptedReads()
{
  const timeout = new EventReadTimeoutError(new Error('No next event'));
  const finiteRead = expect(isEventInputUnavailable(timeout));
  finiteRead.toBe(true);
  const disconnected = expect(isEventInputUnavailable(new TimeoutError()));
  disconnected.toBe(true);
}

function rejectsUnrelatedErrors()
{
  const failure = new Error('EVENTS stream is incomplete');
  const gap = expect(isEventInputUnavailable(failure));
  gap.toBe(false);
  const nameOnly = { name: 'EventReadTimeoutError' };
  const unrelated = expect(isEventInputUnavailable(nameOnly));
  unrelated.toBe(false);
}

it('recognises a finite read timeout or a store outage', recognisesInterruptedReads);
it('leaves event gaps and unrelated failures to the caller', rejectsUnrelatedErrors);
