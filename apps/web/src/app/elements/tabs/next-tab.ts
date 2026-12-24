/** @file Choose a horizontal tab from a browser key and the current tab position. */

import { DialogKey } from '../dialogs/overlay/dialog-key';

/** Wrap arrow navigation and support Home and End across the available tabs. */
export function nextTabIndex(key: string, current: number, length: number): number
{
  if (key === DialogKey.First)
    return 0;
  if (key === DialogKey.Last)
    return length - 1;
  if (key === DialogKey.Right)
    return (current + 1) % length;
  if (key === DialogKey.Left)
    return (current + length - 1) % length;
  return -1;
}
