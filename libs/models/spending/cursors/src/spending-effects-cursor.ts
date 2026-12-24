/** @file Resume the saved changes for the same permit filter. */

import type { SpendingEffectsQuery } from '@opencrane/protocol-models-spending/effects';

import { reportPosition, SpendingReport } from './spending-position.validator.ts';

/** Tell Server to restart this report when its saved page is no longer valid. */
export class SpendingRestart extends Error
{
}

/** Keep the saved position tied to this silo and the permit filter. */
export function continuation(secret: string, silo: string, query: SpendingEffectsQuery)
{
  const identity = [silo, query.permitId ?? null];
  return reportPosition(secret, SpendingReport.Effects, identity, query.continuation, SpendingRestart);
}
