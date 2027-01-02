/** @file Identify content and permission updates when checking a saved command. */

import type { z } from 'zod';
import {
  projectionProgressSchema, projectionState,
} from '@opencrane/protocol-record-receipts/progress';

/** Read access and content progress separately when a change affects both. */
export const ProjectionPart = projectionProgressSchema.keyof().enum;

/** Distinguish an update still in progress from a confirmed change. */
export const ProjectionState = projectionState.enum;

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
