/** @file Find integration rows that need attention or a review of changed tools. */

import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';

import { PresentationState } from '../../../src/app/core/presentation.types';

const reviewPhrase = 'pending review';

/** Choose the statuses that ask the administrator to check a server. */
export function needsAttention(row: IntegrationRow): boolean
{
  const status = row.status.kind;
  return status === PresentationState.NeedsInput || status === PresentationState.Failed
    || status === PresentationState.Unknown || status === PresentationState.AccessChanged;
}

/** Include only servers reporting that a review is pending. */
export function needsReview(row: IntegrationRow): boolean
{
  const detail = row.status.detail.toLowerCase();
  return row.status.kind === PresentationState.NeedsInput && detail.includes(reviewPhrase);
}

/** Choose the registered server named by this page. */
export function findIntegrationRow(
  rows: readonly IntegrationRow[],
  serverId: string,
): IntegrationRow | undefined
{
  for (const row of rows) {
    if (row.serverId === serverId) {
      return row;
    }
  }
  return undefined;
}
