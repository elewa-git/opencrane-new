/** @file Resume call costs for the same payer, assistant and month. */

import type { SpendingCallsQuery } from '@opencrane/protocol-models-spending/types';

import { reportPosition, SpendingReport } from './spending-position.validator.ts';

/** Tell Server to restart this report when its saved page is no longer valid. */
export class SpendingRestart extends Error
{
}

/** Keep the saved position tied to this silo and the paying group, assistant and month. */
export function continuation(secret: string, silo: string, query: SpendingCallsQuery)
{
  const identity = [silo, query.payingGroupId ?? null, query.assistantId ?? null,
    query.month ?? null];
  return reportPosition(secret, SpendingReport.Calls, identity, query.continuation, SpendingRestart);
}
