/** @file Keep the saved record and projection details needed to order tasks across sources. */

import type {
  OverviewRow as Task,
  OverviewSource as Source,
} from '@opencrane/protocol-organisation-overview/types';

/** Use the checked task fields that decide the order and destination of each result. */
type TaskFields = Pick<Task, 'source' | 'id' | 'priority' | 'eventAt' | 'action' | 'href'>;

/** Keep a task tied to its saved record when two sources report the same change. */
export interface OverviewRow extends TaskFields
{
  /** Identify repeated reports about the same underlying record. */
  sourceId: string;
  /** Retain the version used to prepare the task. */
  revision: number;
}

/** Keep the progress of one read alongside the tasks it produced. */
export interface OverviewSource extends Pick<Source, 'name' | 'status' | 'checkedAt'>
{
  /** Keep the last applied event position if the source could report one. */
  checkpoint: number | null;
  /** List the tasks that could be read, including any from a partial result. */
  rows: OverviewRow[];
}
