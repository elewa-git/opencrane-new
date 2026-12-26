/** @file Pair each spending route with the filters and public rows its reader accepts. */

import type { z } from 'zod';

import type { BudgetPageOptions } from '@opencrane/budgets-pages/types';
import type {
  CurrentEffectsQuery,
  CurrentEffectsResponse,
  SpendingCallsQuery,
  SpendingCallsResponse,
  SpendingEffectsQuery,
  SpendingEffectsResponse,
} from '@opencrane/protocol-models-spending/types';

import type { IntegrationOptions } from '../../integrations/routes.ts';

/** Read spending in the session’s silo and check the member’s current role. */
export type SpendingAccess = Pick<IntegrationOptions,
  'silo' | 'binding' | 'store' | 'modelDb' | 'feed'>;

/** Limit the reader to filters validated for one of the three public reports. */
export type ReportQuery = SpendingCallsQuery | SpendingEffectsQuery | CurrentEffectsQuery;

/** Return call costs, saved changes or current charges in their separate public shapes. */
export type ReportPage = SpendingCallsResponse | SpendingEffectsResponse | CurrentEffectsResponse;

/** Keep each reader, its validators and its own restart error together. */
export interface SpendingReportRoute<Query extends ReportQuery, Page extends ReportPage> {
  /** Reject unrecognised filters before doing any membership or spending lookup. */
  query: Pick<z.ZodType<Query>, 'safeParse'>;
  /** Check the public fields after the reader’s current access has been confirmed. */
  response: Pick<z.ZodType<Page>, 'parse'>;
  /** Read only the requested page, using the secret to validate any continuation. */
  loadPage: (options: BudgetPageOptions, query: Query, secret: string) => Promise<Page>;
  /** Recognise an expired or invalid continuation for this specific report. */
  SpendingRestart: new () => Error;
}
