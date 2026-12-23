import type { IntegrationRow } from '@opencrane/protocol';

/** Choose the statuses that ask the administrator to check a server. */
export function needsAttention(row: IntegrationRow): boolean {
  return ['needs_input', 'failed', 'unknown', 'access_changed'].includes(row.status.kind);
}

/** Include only servers reporting that a review is pending. */
export function needsReview(row: IntegrationRow): boolean {
  const detail = row.status.detail.toLowerCase();
  return row.status.kind === 'needs_input' && detail.includes('pending review');
}
