/** @file Revoke access granted to a turn that has stopped. */

import { turnEnded } from './access/messages.ts';
import type { BridgeReport } from '../reports/report-journal.types.ts';

/** Withdraw the grant and wait for the required turn cleanup. */
export async function revokeTurnAccess<Grant>(
  turnId: string,
  waiting: Map<number, (grant: Grant | Error) => void>,
  reports: readonly BridgeReport[],
  revoke: () => Promise<void>,
  endHolds: () => void,
)
{
  // Start revocation before releasing waits, which can otherwise resume a held call.
  const dropping = revoke();
  endHolds();
  for (const [sequence, settle] of waiting) {
    if (reports[sequence - 1]?.turnId !== turnId)
      continue;
    waiting.delete(sequence);
    settle(new Error(turnEnded));
  }
  await dropping;
}
