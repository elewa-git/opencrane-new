/** @file Retry a conditional write only while the caller's access and original facts still hold. */
import { AppendStatus } from '@opencrane/event-store-receipts';

import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import type { EventStore } from '@opencrane/event-store/jetstream';

/** Recheck access after a conflict only if the global position advanced within the deadline. */
export async function appendCheckedState(
  store: Pick<EventStore, 'append' | 'head'>,
  command: AppendCommand & { expectedGlobalSequence: number; deadline: number },
  unchanged: () => Promise<boolean>,
): Promise<AppendResult>
{
  let expectedGlobalSequence = command.expectedGlobalSequence;
  while (performance.now() < command.deadline) {
    if (!await unchanged()) {
      return { status: AppendStatus.Conflict };
    }
    const attempt = { ...command, expectedGlobalSequence };
    const result = await store.append(attempt);
    if (result.status !== AppendStatus.Conflict) {
      return result;
    }
    const latest = await store.head(undefined, command.deadline);
    if (latest === expectedGlobalSequence) {
      return result;
    }
    expectedGlobalSequence = latest;
  }
  const cause = new Error('State check deadline expired');
  return { status: AppendStatus.Unavailable, cause };
}
