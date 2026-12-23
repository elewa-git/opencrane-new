import type { Duplex } from 'node:stream';
import type { ParticipationOptions } from '@opencrane/conversations';
import type { connectMemberFeed } from '@opencrane/projections';

/** Allow the caller to shorten the time available for a desktop access check. */
export interface ViewAccessOptions extends ParticipationOptions {
  deadline?: number;
}

export type DesktopTiming = (
  stage: 'pod_lookup',
  outcome: 'started' | 'ok' | 'error',
  durationMs: number,
) => void;

export interface LiveViewOptions extends ViewAccessOptions {
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
  open(
    computer: { computerId: string; generation: number; podUid?: string | undefined },
    observe?: DesktopTiming,
  ): Promise<Duplex>;
}
