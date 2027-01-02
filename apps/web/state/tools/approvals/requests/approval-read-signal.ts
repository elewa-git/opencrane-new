/** @file Stop approval reads when the conversation changes or the request expires. */

import { untracked } from '@angular/core';
import { ReadPurpose, type ApprovalReadPurpose } from '../approval-cards.types';

/** A stalled request must release its controls when the laptop wakes. */
export const approvalTimeoutMs = 15_000;

/** Limit each status read and cancel polling when its conversation closes. */
export function approvalReadSignal(
  abortSignal: AbortSignal | undefined,
  purpose: ApprovalReadPurpose,
): AbortSignal
{
  const timeout = AbortSignal.timeout(approvalTimeoutMs);
  // Stop a stuck check so it cannot block later checks when a laptop wakes.
  if (purpose === ReadPurpose.Poll && abortSignal) {
    return AbortSignal.any([abortSignal, timeout]);
  }
  return abortSignal ?? timeout;
}

const pollIntervalMs = 3_000;

/** Refresh immediately and every three seconds while this conversation is visible. */
export function startApprovalPolling(read: (signal: AbortSignal) => Promise<void>): () => void
{
  const abort = new AbortController();
  const refresh = read.bind(undefined, abort.signal);
  void untracked(refresh);
  const timer = setInterval(refresh, pollIntervalMs);

  /** Cancel the outstanding request and prevent another poll after leaving. */
  function stopPolling(): void
  {
    abort.abort();
    clearInterval(timer);
  }
  return stopPolling;
}
