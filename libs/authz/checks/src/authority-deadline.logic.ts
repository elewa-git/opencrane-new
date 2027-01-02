/** @file Decide how long an access check stays valid for each kind of operation. */
import { rememberWriteCheckMs } from '@opencrane/events-memory-catalogue';

import { type AuthorityStart, MemoryAccessWindow } from './models/authority-start.model.ts';

const authorityCheckMs = 2_000;
// Allow the repeated initial Memory read checks to finish on a busy local service.
// Cover the slow-store test, whose checks exceed two seconds at 150 ms per read.
// Keep ordinary write checks at two seconds and honour an earlier caller deadline.
const initialMemoryReadCheckMs = 5_000;

/** Keep the earlier caller deadline when applying the limit for this operation. */
export function authorityDeadline(start: AuthorityStart, callerDeadline = Infinity)
{
  if (typeof start === 'number') {
    return Math.min(start + authorityCheckMs, callerDeadline);
  }
  const checkMs = start.kind === MemoryAccessWindow.Remember
    ? rememberWriteCheckMs : initialMemoryReadCheckMs;
  return Math.min(start.started + checkMs, callerDeadline);
}
