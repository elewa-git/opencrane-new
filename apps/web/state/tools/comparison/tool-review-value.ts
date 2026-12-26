/**
 * @file Compare saved JSON values for tool review. Reordering object keys alone
 * leaves a definition unchanged. Reordering array items can change its meaning.
 */

import type { ToolReviewDefinition } from '@opencrane/protocol-tools-definitions/types';

/** Protocol accepts only JSON in saved metadata. A missing field remains distinct from null. */
type SavedValue = Exclude<ToolReviewDefinition['metadata'], undefined>;

/** Compare each item with the value that occupied the same position before the change. */
function _sameItems(before: SavedValue[], after: SavedValue[]): boolean
{
  if (before.length !== after.length)
    return false;
  for (let index = 0; index < before.length; index++)
  {
    if (!sameToolValue(before[index], after[index]))
      return false;
  }
  return true;
}

/** Match object fields by name. Preserve the order of arrays in both saved definitions. */
export function sameToolValue(before: SavedValue | undefined, after: SavedValue | undefined): boolean
{
  if (before === after)
    return true;
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object')
    return false;

  if (Array.isArray(before))
    return Array.isArray(after) && _sameItems(before, after);
  if (Array.isArray(after))
    return false;

  const keys = Object.keys(before);
  if (keys.length !== Object.keys(after).length)
    return false;
  for (const key of keys)
  {
    if (!Object.hasOwn(after, key) || !sameToolValue(before[key], after[key]))
      return false;
  }
  return true;
}
