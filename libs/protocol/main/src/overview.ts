import type { OverviewReply } from './overview.types.ts';

/** Check the page lists, menu inputs and cursor before reading an overview. */
export function isOverviewReply(value: unknown): value is OverviewReply {
  if (value === null || typeof value !== 'object') return false;
  if (!('rows' in value) || !Array.isArray(value.rows)) return false;
  if (!('sources' in value) || !Array.isArray(value.sources)) return false;
  if (!('viewer' in value) || !('capabilities' in value)) return false;
  if (!('next' in value) || !(value.next === null || typeof value.next === 'string')) {
    return false;
  }
  return true;
}
