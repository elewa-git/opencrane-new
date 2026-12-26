/** @file Count admission receipt reads and fail any second attempt for the selected event. */

import { vi } from 'vitest';
import type { ReceiptReadOptions } from './admission.types.ts';

/** Watch both receipt methods and return a counter for the final assertion. */
export function failOnRepeatedReceiptRead(options: ReceiptReadOptions)
{
  const authorisation = options.authorisation;
  const checkReceipt = authorisation.checkApplied.bind(authorisation);
  const appliedReceipt = authorisation.applied.bind(authorisation);
  let reads = 0;

  /** Refuse any retry for this admission while allowing unrelated reads. */
  function recordRead(eventId: string)
  {
    if (eventId !== options.eventId) {
      return;
    }
    reads += 1;
    if (reads > 1) {
      throw new Error('Second admission receipt read is unavailable');
    }
  }

  /** Count checks before asking for the full receipt. */
  function checkApplied(eventId: string)
  {
    recordRead(eventId);
    return checkReceipt(eventId);
  }

  /** Count checks that only need to know whether permission was applied. */
  function applied(eventId: string)
  {
    recordRead(eventId);
    return appliedReceipt(eventId);
  }

  /** Report the number of checks made for this event. */
  function count()
  {
    return reads;
  }
  // Count both methods because the final member read can use the boolean receipt method.
  const receiptSpy = vi.spyOn(authorisation, 'checkApplied');
  receiptSpy.mockImplementation(checkApplied);
  const appliedSpy = vi.spyOn(authorisation, 'applied');
  appliedSpy.mockImplementation(applied);
  return { count };
}
