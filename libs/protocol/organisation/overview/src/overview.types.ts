/** @file Keep the page, task and source types in step with the checked reply. */

import type { z } from 'zod';
import type { overviewReplySchema } from './overview.ts';

/** Keep a single checked page, its next cursor and its navigation data together. */
export type OverviewReply = z.infer<typeof overviewReplySchema>;

/** Supply the information needed for one task or a recent check. */
export type OverviewRow = OverviewReply['rows'][number];

/** Report how far a single source can support the list of tasks. */
export type OverviewSource = OverviewReply['sources'][number];
