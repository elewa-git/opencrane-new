/** @file Identify content and permission updates when checking a saved command. */

import type { z } from 'zod';
import type { projectionProgressSchema } from '@opencrane/protocol-record-receipts/progress';

/** Choose a single update from the two checked on a saved change. */
export type ProjectionPart = keyof z.output<typeof projectionProgressSchema>;

/** Compare checked progress without requiring the rest of a particular change receipt. */
export interface ProjectionProgress
{
  /** Report whether content includes the saved change. */
  readonly content: string;
  /** Report whether permission checks include the same change. */
  readonly iam: string;
}
