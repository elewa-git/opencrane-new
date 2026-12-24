/** @file Resume the current charges report at the same page size. */

import type { CurrentEffectsQuery } from '@opencrane/protocol-models-spending/current';

import { reportPosition, SpendingReport } from './spending-position.validator.ts';

/** Tell Server to restart this report when its saved page is no longer valid. */
export class SpendingRestart extends Error
{
}

/** Keep the saved position tied to this silo and the page size. */
export function continuation(secret: string, silo: string, query: CurrentEffectsQuery)
{
  const identity = [silo, query.limit];
  return reportPosition(secret, SpendingReport.Current, identity, query.continuation, SpendingRestart);
}
