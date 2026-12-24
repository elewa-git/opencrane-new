/** @file Count admission receipt reads and fail any second attempt for the selected event. */

import { vi } from 'vitest';
import type { memberAuthorisation } from '@opencrane/authz';

export interface ReceiptReadOptions {
  authorisation: ReturnType<typeof memberAuthorisation>;
  eventId: string;
}

export function failOnRepeatedReceiptRead(options: ReceiptReadOptions) {
  const authorisation = options.authorisation;
  const checkReceipt = authorisation.checkApplied.bind(authorisation);
  const appliedReceipt = authorisation.applied.bind(authorisation);
  let reads = 0;
  function recordRead(eventId: string) {
    if (eventId !== options.eventId) {
      return;
    }
    reads += 1;
    if (reads > 1) {
      throw new Error('Second admission receipt read is unavailable');
    }
  }
  function checkApplied(eventId: string) {
    recordRead(eventId);
    return checkReceipt(eventId);
  }
  function applied(eventId: string) {
    recordRead(eventId);
    return appliedReceipt(eventId);
  }
  function count() {
    return reads;
  }
  // Count both methods because the final member read can use the boolean receipt method.
  const receiptSpy = vi.spyOn(authorisation, 'checkApplied');
  receiptSpy.mockImplementation(checkApplied);
  const appliedSpy = vi.spyOn(authorisation, 'applied');
  appliedSpy.mockImplementation(applied);
  return { count };
}
