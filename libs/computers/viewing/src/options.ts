/** @file Describe the permission and stream access required to view a desktop. */
import type { Duplex } from 'node:stream';
import type { ParticipationOptions } from '@opencrane/people-groups/options';
import type { connectMemberFeed } from '@opencrane/projections-database/postgres';

import type { ViewOutcome, ViewStage } from './view-timing.ts';

/** Allow the caller to shorten the time available for a desktop access check. */
export interface ViewAccessOptions extends ParticipationOptions {
  /** Stop the check at this monotonic time in milliseconds if the usual limit is later. */
  deadline?: number;
}

/** Report only the time spent resolving the current Computer Pod. */
export type DesktopTiming = (
  stage: typeof ViewStage.Pod,
  outcome: typeof ViewOutcome.Started | typeof ViewOutcome.Succeeded | typeof ViewOutcome.Failed,
  durationMs: number,
) => void;

/** Supply what Server needs to check a viewer and connect them to the current desktop. */
export interface LiveViewOptions extends ViewAccessOptions {
  /** Find the member who belongs to the signed-in identity. */
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
  /** Connect to the desktop in the exact Pod that was checked. */
  open(
    computer: { computerId: string; generation: number; podUid?: string | undefined },
    observe?: DesktopTiming,
  ): Promise<Duplex>;
}
