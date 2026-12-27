/** @file Decide how long an access check stays valid for each kind of operation. */
import { rememberWriteCheckMs } from '@opencrane/events-memory-catalogue';

/** Select the access deadline for each Memory operation before checking any grants. */
export const MemoryAccessWindow = {
  /** Allow the initial read to wait for the active turn and its saved permissions. */
  InitialRead: 'initial_memory_read',
  /** Keep a Remember write within its original access deadline. */
  Remember: 'remember_write',
} as const;

/** Record the start of the permission check for the first delivery of saved facts. */
export type InitialMemoryReadStart = {
  /** Apply the initial delivery limit. */
  kind: typeof MemoryAccessWindow.InitialRead;
  /** Measure elapsed time on the caller’s monotonic clock. */
  started: number;
};

/** Identify the short access check that protects a single Remember command. */
export type RememberWriteStart = {
  /** Apply the Remember write limit. */
  kind: typeof MemoryAccessWindow.Remember;
  /** Measure elapsed time on the caller’s monotonic clock. */
  started: number;
};
/** Give the start time alone for the ordinary limit, or name the Memory operation being checked. */
export type AuthorityStart = number | InitialMemoryReadStart | RememberWriteStart;

const authorityCheckMs = 2_000;
// Allow the repeated initial Memory read checks to finish on a busy local service.
// Cover the slow-store test, whose checks exceed two seconds at 150 ms per read.
// Keep ordinary write checks at two seconds and honour an earlier caller deadline.
const initialMemoryReadCheckMs = 5_000;

/** Keep the earlier caller deadline when applying the limit for this operation. */
export function authorityDeadline(start: AuthorityStart, callerDeadline: number) {
  if (typeof start === 'number') {
    return Math.min(start + authorityCheckMs, callerDeadline);
  }
  const checkMs = start.kind === MemoryAccessWindow.Remember
    ? rememberWriteCheckMs : initialMemoryReadCheckMs;
  return Math.min(start.started + checkMs, callerDeadline);
}
