/** @file Combine pending and saved rows for the active assistant conversation. */

import type { ChatRow } from '@opencrane/protocol';

/** Display temporary messages with no saved position after the confirmed ones. */
export function transcriptOrder(left: ChatRow, right: ChatRow): number
{
  const leftPosition = left.position || Infinity;
  const rightPosition = right.position || Infinity;
  return leftPosition - rightPosition;
}
